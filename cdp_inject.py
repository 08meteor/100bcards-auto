#!/usr/bin/env python3
"""CDP 注入器：通过远程调试端口把自动抽卡脚本注入 100bcards 页面（纯标准库实现）"""
import base64, hashlib, json, os, socket, struct, sys, time, urllib.request

DEBUG_HOST = '127.0.0.1'
DEBUG_PORT = 9222
SCRIPT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '100bcards-auto.user.js')


def list_pages():
    req = urllib.request.urlopen(f'http://{DEBUG_HOST}:{DEBUG_PORT}/json', timeout=5)
    return json.load(req)


class WS:
    """最小化 WebSocket 客户端（客户端帧必须掩码）"""

    def __init__(self, url):
        assert url.startswith('ws://')
        rest = url[5:]
        path = '/' + rest.split('/', 1)[1] if '/' in rest else '/'
        hostport = rest.split('/', 1)[0]
        host, port = hostport.split(':') if ':' in hostport else (hostport, 80)
        self.sock = socket.create_connection((host, int(port)), timeout=30)
        key = base64.b64encode(os.urandom(16)).decode()
        req = (f'GET {path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\n'
               f'Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n')
        self.sock.sendall(req.encode())
        buf = b''
        while b'\r\n\r\n' not in buf:
            buf += self.sock.recv(4096)
        head, self.buf = buf.split(b'\r\n\r\n', 1)
        if b' 101 ' not in head.split(b'\r\n')[0]:
            raise RuntimeError('握手失败: ' + head.decode(errors='replace')[:200])

    def _recv_exact(self, n):
        while len(self.buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise EOFError('连接被关闭')
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def send(self, msg):
        payload = msg.encode()
        n = len(payload)
        header = bytearray([0x81])  # FIN + text
        if n < 126:
            header.append(0x80 | n)
        elif n < 65536:
            header.append(0x80 | 126)
            header += struct.pack('>H', n)
        else:
            header.append(0x80 | 127)
            header += struct.pack('>Q', n)
        mask = os.urandom(4)
        header += mask
        self.sock.sendall(bytes(header) + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))

    def recv(self):
        while True:
            b1, b2 = self._recv_exact(2)
            opcode = b1 & 0x0F
            n = b2 & 0x7F
            if n == 126:
                n = struct.unpack('>H', self._recv_exact(2))[0]
            elif n == 127:
                n = struct.unpack('>Q', self._recv_exact(8))[0]
            payload = self._recv_exact(n)
            if opcode == 1:
                return payload.decode('utf-8', errors='replace')
            if opcode == 8:
                raise EOFError('服务端关闭连接')
            # 2=binary 9=ping 10=pong：忽略（CDP 偶发 ping，不回也不影响评估调用）


class CDP:
    def __init__(self, ws_url):
        self.ws = WS(ws_url)
        self.mid = 0

    def call(self, method, params):
        self.mid += 1
        mid = self.mid
        self.ws.send(json.dumps({'id': mid, 'method': method, 'params': params}))
        deadline = time.time() + 60
        while time.time() < deadline:
            msg = json.loads(self.ws.recv())
            if msg.get('id') == mid:
                return msg
        raise TimeoutError(method)

    def evaluate(self, expr):
        r = self.call('Runtime.evaluate', {'expression': expr, 'returnByValue': True})
        res = r.get('result', {}).get('result', {})
        if 'exceptionDetails' in r.get('result', {}):
            raise RuntimeError('页面执行出错: ' + json.dumps(r['result']['exceptionDetails'])[:500])
        return res.get('value')


def find_game_page():
    for t in list_pages():
        if t.get('type') == 'page' and '100bcards.com' in t.get('url', ''):
            return t
    return None


def main():
    page = find_game_page()
    if not page:
        print('未找到 100bcards 页面')
        sys.exit(1)

    cdp = CDP(page['webSocketDebuggerUrl'])

    # 1) 探测是否已注入过（面板存在说明已注入）
    probe = cdp.evaluate("!!document.getElementById('auto-panel')")
    if probe:
        print('脚本已注入，直接启动')
    else:
        with open(SCRIPT_PATH, encoding='utf-8') as f:
            script = f.read()
        # 注入脚本 + 立即点击「开始」
        boot = (script +
                "\n;(function(){var b=document.getElementById('ap-toggle');"
                "if(b && /开始/.test(b.textContent)){b.click();return '已启动'}"
                "return '面板未找到'})();")
        r = cdp.call('Runtime.evaluate', {'expression': boot, 'returnByValue': True})
        if 'exceptionDetails' in r.get('result', {}):
            print('注入失败:', json.dumps(r['result']['exceptionDetails'])[:400])
            sys.exit(1)
        print('注入结果:', r['result'].get('result', {}).get('value'))

    # 2) 等几秒后读取运行状态
    time.sleep(6)
    status = cdp.evaluate(
        "JSON.stringify({screen: document.body.dataset.screen,"
        " stat: (document.getElementById('ap-stat')||{}).textContent,"
        " busy: document.getElementById('pouch')?.getAttribute('aria-busy')})")
    print('运行状态:', status)


if __name__ == '__main__':
    main()
