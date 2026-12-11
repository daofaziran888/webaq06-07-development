from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx = b.new_context(viewport={"width":1440,"height":1200})
    page = ctx.new_page()
    page.goto('http://127.0.0.1:5173/report-flow?report=REPO-0001', wait_until='networkidle')
    page.screenshot(path='/workspace/e2e-verify/shots/flow-empty.png', full_page=True)
    page.goto('http://127.0.0.1:5173/dossier?report=REPO-0001', wait_until='networkidle')
    page.screenshot(path='/workspace/e2e-verify/shots/dossier-empty.png', full_page=True)
    page.goto('http://127.0.0.1:5173/report', wait_until='networkidle')
    page.screenshot(path='/workspace/e2e-verify/shots/report-workbench.png', full_page=True)
    b.close()
print('shots done')
