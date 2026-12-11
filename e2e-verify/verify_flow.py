"""端到端验证：报告送审/撤回/重送 + 轮次实收 + 区段核准/签发 + 更正两分支。

用法：/opt/fe29-browser/bin/python verify_flow.py
需要 dev server 已在 http://127.0.0.1:5173 运行。
"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:5173").rstrip("/")
SHOTS = Path(__file__).parent / "shots"
SHOTS.mkdir(exist_ok=True)

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))


def body_text(page, selector):
    el = page.query_selector(selector)
    return el.inner_text() if el else ""


def wait_text(page, selector, needle, timeout=15000):
    try:
        page.wait_for_function(
            f"(el) => el && el.innerText.includes({json.dumps(needle)})",
            arg=page.query_selector(selector),
            timeout=timeout,
        )
        return True
    except Exception:
        return False


def fresh_context(browser):
    ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, accept_downloads=True)
    page = ctx.new_page()
    page.on("console", lambda msg: None)
    page.on("pageerror", lambda err: print("  [pageerror]", err))
    return ctx, page


def drive_common(page, branch_tag):
    """从 /report 送交审读 → 流转台签收共用单 → 撤回 → 重送 → 证据包实收东段措施。"""
    # 1. 报告编辑工作台：REPO-0001(id=1) 送交审读
    page.goto(f"{BASE}/report", wait_until="networkidle")
    page.wait_for_selector('[data-testid="row-1"]', timeout=20000)
    page.click('[data-testid="action-1-送交审读"]')
    page.wait_for_selector('[data-testid="row-1"][data-status="待审读"]', timeout=10000)
    check(f"{branch_tag} 工作台送交审读→待审读", True)
    strip = body_text(page, '[data-testid="strip-card-REPO-0001"]')
    check(f"{branch_tag} 报告编辑条带回写第1轮", "第 1 轮" in strip, strip[:120])

    # 2. 流转台签收东西两段共用指标单（用默认表单）
    page.goto(f"{BASE}/report-flow?report=REPO-0001", wait_until="networkidle")
    page.wait_for_selector('[data-testid="btn-sign-open"]', timeout=20000)
    page.click('[data-testid="btn-sign-open"]')
    page.wait_for_selector('[data-testid="btn-sign-confirm"]')
    page.click('[data-testid="btn-sign-confirm"]')
    ok = wait_text(page, '[data-testid="flow-message"]', "已签收")
    check(f"{branch_tag} 首轮共用指标签收单已签收", ok, body_text(page, '[data-testid="flow-message"]'))
    sign_card = body_text(page, '[data-testid="round-card-1"]')
    check(f"{branch_tag} 签收单覆盖东西两段", "覆盖东段、西段" in sign_card or "东段、西段" in sign_card, sign_card[:200])
    check(f"{branch_tag} 签收引文保留重点", "<strong>" in page.eval_on_selector(
        '[data-testid="round-card-1"] .receipt-card', "el => el.innerHTML") or "76%" in sign_card)

    # 3. 撤回首轮
    page.click('[data-testid="btn-withdraw-open"]')
    page.fill('[data-testid="withdraw-reason"]', "西段材料未齐，先撤回补做。")
    page.click('[data-testid="btn-withdraw-confirm"]')
    ok = wait_text(page, '[data-testid="flow-message"]', "已撤回")
    check(f"{branch_tag} 首轮撤回", ok, body_text(page, '[data-testid="flow-message"]'))
    banner = body_text(page, '[data-testid="flow-status-banner"]')
    check(f"{branch_tag} 横幅状态已撤回", "已撤回" in banner, banner[:120])
    check(f"{branch_tag} 撤回后出现重送按钮", page.query_selector('[data-testid="btn-submit-review"]') is not None)

    # 4. 重送开启第 2 轮
    page.click('[data-testid="btn-submit-review"]')
    ok = wait_text(page, '[data-testid="flow-message"]', "重送")
    check(f"{branch_tag} 重送开启第2轮", ok, body_text(page, '[data-testid="flow-message"]'))
    page.wait_for_selector('[data-testid="round-card-2"]', timeout=10000)
    check(f"{branch_tag} 第2轮卡片存在且注明重送", "重送" in body_text(page, '[data-testid="round-card-2"]'))

    # 5. 证据包实收东段措施补件（一键示例）
    page.goto(f"{BASE}/dossier?report=REPO-0001", wait_until="networkidle")
    page.wait_for_selector('[data-testid="intake-example"]', timeout=20000)
    page.click('[data-testid="intake-example"]')
    page.click('[data-testid="intake-submit"]')
    ok = wait_text(page, '[data-testid="intake-message"]', "已实收")
    check(f"{branch_tag} 证据包本轮实收东段措施出回执", ok, body_text(page, '[data-testid="intake-message"]'))
    receipt = page.query_selector('[data-testid="round-intake"] [data-segment="east"]')
    check(f"{branch_tag} 东段实收回执卡片可见", receipt is not None)
    # 重复提交同一来件（重新填入同一示例编号后再次提交）只记一次
    page.click('[data-testid="intake-example"]')
    page.click('[data-testid="intake-submit"]')
    msg2 = body_text(page, '[data-testid="intake-message"]')
    check(f"{branch_tag} 重复实收本轮只记一次", "只记一次" in msg2, msg2)
    east_receipts = page.eval_on_selector_all(
        '[data-testid="round-intake"] .ri-receipt-card[data-segment="east"]', "els => els.length")
    check(f"{branch_tag} 东段回执仍只有1条", east_receipts == 1, f"count={east_receipts}")


def branch_a(browser):
    tag = "分支A(已签发)"
    ctx, page = fresh_context(browser)
    try:
        drive_common(page, tag)

        # 6. 证据包卡片上核准东段 → 签发东段副本
        page.wait_for_selector('[data-testid="approve-east"]', timeout=10000)
        page.click('[data-testid="approve-east"]')
        ok = wait_text(page, '[data-testid="issue-message"]', "核准")
        check(f"{tag} 证据包内核准东段", ok, body_text(page, '[data-testid="issue-message"]'))
        status_east = body_text(page, '[data-testid="issue-status-east"]')
        check(f"{tag} 东段签发状态变为可签发", "可签发" in status_east, status_east)
        check(f"{tag} 西段仍不可签发", "不可签发" in body_text(page, '[data-testid="issue-status-west"]') or "未齐证" in body_text(page, '[data-testid="issue-status-west"]'))

        page.click('[data-testid="issue-east"]')
        ok = wait_text(page, '[data-testid="issue-message"]', "已签发")
        check(f"{tag} 签发东段公开副本", ok, body_text(page, '[data-testid="issue-message"]'))
        page.wait_for_selector('[data-testid="edition-1"]', timeout=10000)
        ed1 = body_text(page, '[data-testid="edition-1"]')
        check(f"{tag} 第1版标记为东段副本且带核准依据", "东段副本" in ed1 and "核准依据" in ed1, ed1[:200])

        # 下载副本，文件名含东段
        with page.expect_download(timeout=10000) as dl_info:
            page.click('[data-testid="download-edition-1"]')
        dl = dl_info.value
        check(f"{tag} 东段副本可下载", "东段" in dl.suggested_filename, dl.suggested_filename)

        # 7. 流转台登记更正（默认编号）
        page.goto(f"{BASE}/report-flow?report=REPO-0001", wait_until="networkidle")
        page.wait_for_selector('[data-testid="btn-correction-submit"]')
        page.fill('[data-testid="correction-carrier"]', "CORR-EAST-SIGN-01")
        page.click('[data-testid="btn-correction-submit"]')
        ok = wait_text(page, '[data-testid="correction-message"]', "已按「已签发副本」分支")
        check(f"{tag} 更正走副本追办分支", ok, body_text(page, '[data-testid="flow-message"]'))
        todo_text = body_text(page, '[data-testid="todo-panel"]')
        dest_href = page.eval_on_selector('[data-testid^="todo-dest-TODO-"]', "el => el.getAttribute('href')") if page.query_selector('[data-testid^="todo-dest-TODO-"]') else ""
        check(f"{tag} 待办回写第1版东段副本追办去向",
              "第 1 版东段副本" in todo_text and dest_href.startswith("/dossier"), f"href={dest_href}")

        # 8. 证据包副本出现更正追办横幅，原副本内容仍可查
        page.goto(f"{BASE}/dossier?report=REPO-0001&edition=1", wait_until="networkidle")
        page.wait_for_selector('[data-testid="edition-correction-banner"]', timeout=10000)
        banner = body_text(page, '[data-testid="edition-correction-banner"]')
        check(f"{tag} 原副本挂更正追办且声明原样留存", "追办" in banner and "原样" in banner, banner[:200])
        check(f"{tag} 原副本下载按钮仍在", page.query_selector('[data-testid="download-edition-1"]') is not None)

        # 9. 刷新/重进后待办与更正仍在（接班人视角）
        page.reload(wait_until="networkidle")
        page.goto(f"{BASE}/report-flow?report=REPO-0001", wait_until="networkidle")
        todo_after = body_text(page, '[data-testid="todo-panel"]')
        check(f"{tag} 重进后追办待办仍可查到", "第 1 版东段副本" in todo_after)
        corr_hist = body_text(page, '[data-testid="correction-history"]')
        check(f"{tag} 更正去向记录持久化", "副本追办" in corr_hist and "CORR-EAST-SIGN-01" in corr_hist)

        # localStorage 状态断言
        flow_raw = page.evaluate("() => localStorage.getItem('risk-report-desk:review-flow:v1')")
        flow = json.loads(flow_raw)["REPO-0001"]
        check(f"{tag} 存储中首轮签收东段已标记撤回",
              flow["rounds"][0]["signOffs"][0]["withdrawnSegments"] == ["east"])
        check(f"{tag} 存储中更正分支 edition_chase 且 editionNumber=1",
              flow["corrections"][0]["branch"] == "edition_chase" and flow["corrections"][0]["editionNumber"] == 1)
        entries = json.loads(page.evaluate("() => localStorage.getItem('risk-report-desk:entries')"))
        rep = [r for r in entries["report"] if r["报告编号"] == "REPO-0001"][0]
        check(f"{tag} 报告行状态仍待审读（东段单独核准）", rep["status"] == "待审读", rep["status"])
        ctx.close()
    except Exception as exc:
        page.screenshot(path=str(SHOTS / "branch_a_error.png"), full_page=True)
        check(f"{tag} 脚本异常", False, repr(exc))
        ctx.close()


def branch_b(browser):
    tag = "分支B(仅实收)"
    ctx, page = fresh_context(browser)
    try:
        drive_common(page, tag)

        # 6. 不核准东段，下一班直接尝试签发 → 被闸门挡住，记录失败尝试
        page.wait_for_selector('[data-testid="issue-east"]', timeout=10000)
        page.click('[data-testid="issue-east"]')
        ok = wait_text(page, '[data-testid="issue-message"]', "不能签出东段副本")
        check(f"{tag} 仅实收时尝试签发被拦截", ok, body_text(page, '[data-testid="issue-message"]'))
        page.click('[data-testid="issue-attempts"] summary')
        attempts = body_text(page, '[data-testid="issue-attempts"]')
        check(f"{tag} 失败签发尝试留痕", "未签发" in attempts and "东段" in attempts, attempts[:200])
        editions = page.eval_on_selector_all('[data-testid^="edition-"]', "els => els.map(e => e.dataset.editionNumber)")
        check(f"{tag} 没有任何副本实际出具", editions == [], str(editions))

        # 7. 收到更正 → 本轮补签待办分支
        page.goto(f"{BASE}/report-flow?report=REPO-0001", wait_until="networkidle")
        page.wait_for_selector('[data-testid="btn-correction-submit"]')
        page.fill('[data-testid="correction-carrier"]', "CORR-EAST-SIGN-02")
        page.click('[data-testid="btn-correction-submit"]')
        ok = wait_text(page, '[data-testid="correction-message"]', "已按「仅实收未签发」分支")
        check(f"{tag} 更正走本轮补签分支", ok, body_text(page, '[data-testid="flow-message"]'))
        todo_panel = body_text(page, '[data-testid="todo-panel"]')
        check(f"{tag} 补签待办回到第2轮且含实收回执编号/来件",
              "补签东段指标" in todo_panel and "SUPP-EAST-02" in todo_panel, todo_panel[:300])
        check(f"{tag} 待办去向为流转台", page.query_selector('[data-testid^="todo-dest-TODO-"]') is not None)

        # 8. 东段措施实收记录仍可续查（证据包）
        page.goto(f"{BASE}/dossier?report=REPO-0001", wait_until="networkidle")
        east_count = page.eval_on_selector_all(
            '[data-testid="round-intake"] .ri-receipt-card[data-segment="east"]', "els => els.length")
        check(f"{tag} 东段措施实收仍可查", east_count == 1, f"count={east_count}")
        check(f"{tag} 证据包仍无签发记录", page.query_selector('[data-testid="dossier-editions"] .evidence-card') is None)

        # 9. 接班人重进流转台，完成补签
        page.goto(f"{BASE}/report-flow?report=REPO-0001", wait_until="networkidle")
        resign_btn = page.query_selector('[data-testid^="btn-resign-TODO-"]')
        check(f"{tag} 重进后补签按钮仍在", resign_btn is not None)
        if resign_btn:
            resign_btn.click()
            page.wait_for_selector('[data-testid="btn-resign-confirm"]')
            page.click('[data-testid="btn-resign-confirm"]')
            ok = wait_text(page, '[data-testid="flow-message"]', "补签")
            check(f"{tag} 本轮补签完成并关闭待办", ok, body_text(page, '[data-testid="flow-message"]'))

        flow_raw = page.evaluate("() => localStorage.getItem('risk-report-desk:review-flow:v1')")
        flow = json.loads(flow_raw)["REPO-0001"]
        check(f"{tag} 存储中更正分支 resign_todo", flow["corrections"][0]["branch"] == "resign_todo")
        check(f"{tag} 无副本追办待办", not any(t["type"] == "edition_correction" for t in flow["todos"]))
        check(f"{tag} 东段实收未被更正删除",
              any(i["segment"] == "east" and i["carrier"] == "SUPP-EAST-02" for r in flow["rounds"] for i in r["intakes"]))
        ctx.close()
    except Exception as exc:
        page.screenshot(path=str(SHOTS / "branch_b_error.png"), full_page=True)
        check(f"{tag} 脚本异常", False, repr(exc))
        ctx.close()


def branch_c(browser):
    """JSON 来件登记（带 segment）走整批轮次实收；更正从证据包面板登记并追办已签发副本。"""
    tag = "分支C(JSON来件+证据包更正)"
    ctx, page = fresh_context(browser)
    try:
        # 首轮送审（工作台）
        page.goto(f"{BASE}/report", wait_until="networkidle")
        page.wait_for_selector('[data-testid="row-1"]', timeout=20000)
        page.click('[data-testid="action-1-送交审读"]')
        page.wait_for_selector('[data-testid="row-1"][data-status="待审读"]', timeout=10000)
        # 签收共用单 + 撤回 + 重送（流转台）
        page.goto(f"{BASE}/report-flow?report=REPO-0001", wait_until="networkidle")
        page.wait_for_selector('[data-testid="btn-sign-open"]', timeout=20000)
        page.click('[data-testid="btn-sign-open"]')
        page.click('[data-testid="btn-sign-confirm"]')
        wait_text(page, '[data-testid="flow-message"]', "已签收")
        page.click('[data-testid="btn-withdraw-open"]')
        page.fill('[data-testid="withdraw-reason"]', "西段待补")
        page.click('[data-testid="btn-withdraw-confirm"]')
        wait_text(page, '[data-testid="flow-message"]', "已撤回")
        page.click('[data-testid="btn-submit-review"]')
        wait_text(page, '[data-testid="flow-message"]', "重送")

        # JSON 来件登记页：填入带 segment=east 的轮次补件示例并登记
        page.goto(f"{BASE}/dossier/intake", wait_until="networkidle")
        page.click('button:has-text("填入东段轮次补件示例")')
        page.click('button:has-text("检查来件")')
        page.wait_for_selector('button:has-text("登记本批来件")', timeout=10000)
        page.click('button:has-text("登记本批来件")')
        ok = wait_text(page, 'p[role="status"]', "已按本轮区段实收")
        check(f"{tag} JSON 带区段来件登记为本轮实收", ok, body_text(page, 'section.intake p[role="status"]'))

        # 证据包能看到该来件的东段回执
        page.goto(f"{BASE}/dossier?report=REPO-0001", wait_until="networkidle")
        page.wait_for_selector('[data-testid="round-intake"]', timeout=15000)
        carrier_visible = page.evaluate(
            "() => document.querySelector('[data-testid=round-intake]')?.innerText.includes('IN-EAST-R2')")
        check(f"{tag} 证据包显示 JSON 批次东段回执", bool(carrier_visible))

        # 核准东段并签发
        page.wait_for_selector('[data-testid="approve-east"]', timeout=10000)
        page.click('[data-testid="approve-east"]')
        wait_text(page, '[data-testid="issue-message"]', "核准")
        page.click('[data-testid="issue-east"]')
        ok = wait_text(page, '[data-testid="issue-message"]', "已签发")
        check(f"{tag} 东段副本签发", ok, body_text(page, '[data-testid="issue-message"]'))
        page.wait_for_selector('[data-testid="edition-1"]', timeout=10000)

        # 直接在证据包的更正面板登记更正
        page.fill('[data-testid="correction-carrier"]', "CORR-DOSSIER-03")
        page.click('[data-testid="btn-correction-submit"]')
        ok = wait_text(page, '[data-testid="correction-message"]', "已按「已签发副本」分支")
        check(f"{tag} 证据包更正面板走副本追办", ok, body_text(page, '[data-testid="correction-message"]'))
        page.wait_for_selector('[data-testid="edition-correction-banner"]', timeout=10000)
        check(f"{tag} 副本横幅出现更正追办", "CORR-DOSSIER-03" in body_text(page, '[data-testid="edition-correction-banner"]'))

        flow = json.loads(page.evaluate("() => localStorage.getItem('risk-report-desk:review-flow:v1')"))["REPO-0001"]
        check(f"{tag} 存储分支为 edition_chase",
              flow["corrections"][0]["carrier"] == "CORR-DOSSIER-03"
              and flow["corrections"][0]["branch"] == "edition_chase"
              and flow["corrections"][0]["editionNumber"] == 1)
        check(f"{tag} JSON 批次只生成一批回执",
              len([b for r in flow["rounds"] for b in r["intakeBatches"] if b["carrier"] == "IN-EAST-R2"]) == 1)
        ctx.close()
    except Exception as exc:
        page.screenshot(path=str(SHOTS / "branch_c_error.png"), full_page=True)
        check(f"{tag} 脚本异常", False, repr(exc))
        ctx.close()


with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path="/usr/bin/chromium",
        args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
    )
    branch_a(browser)
    branch_b(browser)
    branch_c(browser)
    browser.close()

failed = [r for r in results if not r[1]]
print("\n==== E2E SUMMARY ====")
for name, ok, detail in results:
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
