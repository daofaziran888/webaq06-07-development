from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox','--disable-dev-shm-usage'])
    page = b.new_page()
    page.goto('http://127.0.0.1:5173/', wait_until='networkidle')
    print('TITLE:', page.title())
    print('NAV:', page.inner_text('.nav-list')[:200])
    b.close()
