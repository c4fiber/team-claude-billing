from pathlib import Path
import base64,sys
src=Path(__file__).parent
Path(sys.argv[2]).parent.mkdir(parents=True,exist_ok=True)
modules=Path(sys.argv[1])
def encode(path):
    return base64.b64encode((modules/path).read_bytes()).decode()
html=(src/'base.html').read_text().replace("script-src 'unsafe-inline';","script-src 'unsafe-inline' 'wasm-unsafe-eval'; worker-src blob:; connect-src blob: data:; img-src data: blob:;")
worker=encode('tesseract.js-core/tesseract-core-lstm.wasm.js')
engine=encode('tesseract.js/dist/worker.min.js')
js=(modules/'tesseract.js/dist/tesseract.min.js').read_text().replace('</script','<\\/script')
assets=f'<script>{js}\n</script><script>const binaries=["{worker}","{engine}"];const languages={{'
for lang in ('kor','eng'):
    assets+=lang+':"'+encode(f'@tesseract.js-data/{lang}/4.0.0_best_int/{lang}.traineddata.gz')+'",'
assets+='}</script>'
html=html.replace('</html>',assets+'<script>\n'+(src/'scan.js').read_text()+'\n</script></html>')
notices='Tesseract.js / tesseract.js-core / tessdata (kor, eng)\n'+(src/'LICENSE-Core').read_text()
Path(sys.argv[2]).write_text(html.replace('</html>', '<details><summary>OCR 라이선스</summary><pre>'+notices+'</pre></details></html>'))
if '--online' in sys.argv:
    target=Path(sys.argv[2])
    html=target.read_text().replace("connect-src blob: data:;", "connect-src 'self' blob: data:;")
    html=html.replace('외부 전송과 자동 저장은 없습니다.', '관리자 콘솔 · 캡처와 카카오뱅크 이름은 기기에서만 처리합니다. 대조 시 워크스페이스 이름과 금액을 이 서버에 전송합니다.')
    html=html.replace('빈칸을 0원으로 처리합니다.', '체크하면 해당 월의 KV 결과를 교체하고 Discord 공지를 갱신합니다.')
    html=html.replace('선택한 화면 읽기','캡처 인식 및 자동 반영')
    html=html.replace('처음이면 바로 시작하세요. 저장한 명부가 있으면 아래에서 먼저 불러오세요.', '명부와 조회 월을 먼저 설정하세요. 회비가 준비된 경우 일치한 내역은 즉시 저장되고 Discord에 반영됩니다.')
    html=html.replace('<div id="result"', '''<section><h2>④ KV 및 Discord</h2>
<pre id="syncStatus" role="status" style="white-space:pre-wrap">캡처 대기 중 · 미등록 공지는 KV에만 저장됩니다.</pre>
<button id="syncAgain">저장 다시 시도</button> <button id="retrySync">저장본으로 공지 재동기화</button></section><div id="result"''')
    html=html.replace('</html>', '<script>'+ (src/'online.js').read_text()+'</script></html>')
    target.write_text(html)
