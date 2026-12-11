# Draws the README graphics, light and dark: python3 docs/img/gen.py docs/img
import sys
out = sys.argv[1]
T = {
 "light": dict(bg="#fcfcfb", card="#ffffff", line="#dcdbd5", ink="#0b0b0b", ink2="#52514e", ink3="#7b7a75", blue="#2a78d6", blueT="#e6f0fd", orange="#eb6834", orangeT="#fdebe3", track="#e9e8e3", hl="#fff4c7"),
 "dark":  dict(bg="#1a1a19", card="#232322", line="#3b3b38", ink="#f0efec", ink2="#c3c2b7", ink3="#8f8e86", blue="#3987e5", blueT="#12294a", orange="#d95926", orangeT="#3d1e12", track="#2e2e2c", hl="#3d3511"),
}
F = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"
M = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"
def svg(w, h, body, c, title):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-label="{title}" font-family="{F}"><title>{title}</title><rect width="{w}" height="{h}" rx="14" fill="{c["bg"]}"/>{body}</svg>'
def t(x, y, s, size, fill, weight=400, anchor="start", font=None, extra=""):
    return f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" font-weight="{weight}" text-anchor="{anchor}"{f" font-family=\"{font}\"" if font else ""}{extra}>{s}</text>'
def box(x, y, w, h, fill, stroke, r=12, sw=1.5):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>'
def arrow(x1, y1, x2, y2, col, mid):
    return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{col}" stroke-width="2" marker-end="url(#{mid})"/>'
def marker(mid, col):
    return f'<marker id="{mid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="{col}"/></marker>'

def hero(c):
    b = f'<defs>{marker("a", c["ink3"])}{marker("b", c["blue"])}{marker("o", c["orange"])}</defs>'
    b += t(56, 84, "Savant Ledger", 50, c["ink"], 700)
    b += t(56, 124, "One shared memory for a whole swarm of agents. It keeps everything,", 21, c["ink2"])
    b += t(56, 152, "and answers with the exact entry: who wrote it, when, word for word.", 21, c["ink2"])
    # agents
    b += t(56, 216, "AGENTS · ANY MODEL", 12, c["ink3"], 600, extra=' letter-spacing="1.2"')
    names = ["ana", "ben", "cy", "dee", "eli", "fay"]
    for i, n in enumerate(names):
        x, y = 56 + (i % 2) * 112, 234 + (i // 2) * 58
        b += box(x, y, 100, 44, c["card"], c["line"], 22)
        b += f'<circle cx="{x+22}" cy="{y+22}" r="7" fill="{c["ink3"]}"/>' + t(x + 38, y + 28, n, 16, c["ink"], 500)
    b += t(56, 428, "plus any number more", 14, c["ink3"])
    # record
    rx, ry, rw = 390, 196, 460
    b += t(rx, 216, "THE RECORD · APPEND-ONLY · UP TO 1M TOKENS A VOLUME", 12, c["ink3"], 600, extra=' letter-spacing="1.2"')
    b += box(rx, 230, rw, 236, c["card"], c["line"])
    rows = [("#00969", "cy · action", "ran clock-check on db-2", False), ("#00970", "ben · finding", "pool.conf allows 5 connections", False), ("#00971", "ana · finding", "db-2 clock is 39.6 s ahead", True), ("#00972", "lead · goal", "Find all three root causes", False), ("#00973", "dee · focus", "replication alarm flapping", False)]
    for i, (lab, who, txt, hot) in enumerate(rows):
        y = 246 + i * 42
        if hot: b += f'<rect x="{rx+8}" y="{y}" width="{rw-16}" height="36" rx="8" fill="{c["blueT"]}" stroke="{c["blue"]}" stroke-width="1.5"/>'
        b += t(rx + 22, y + 23, lab, 14, c["blue"] if hot else c["ink3"], 600, font=M)
        b += t(rx + 96, y + 23, who, 14, c["ink2"], 500)
        b += t(rx + 214, y + 23, txt, 14, c["ink"])
    # models
    mx = 950
    b += t(mx, 216, "SUBQ MODELS", 12, c["ink3"], 600, extra=' letter-spacing="1.2"')
    b += box(mx, 230, 198, 108, c["blueT"], c["blue"])
    b += t(mx + 18, 262, "Savant", 20, c["ink"], 700) + t(mx + 18, 286, "reads the open volume", 14, c["ink2"]) + t(mx + 18, 306, "from cache and points:", 14, c["ink2"]) + t(mx + 18, 326, "#00971", 14, c["blue"], 600, font=M)
    b += box(mx, 358, 198, 108, c["orangeT"], c["orange"])
    b += t(mx + 18, 390, "Snap", 20, c["ink"], 700) + t(mx + 18, 414, "checks each entry and", 14, c["ink2"]) + t(mx + 18, 434, "routes news to whoever", 14, c["ink2"]) + t(mx + 18, 454, "it concerns", 14, c["ink2"])
    # arrows
    b += arrow(286, 276, 382, 276, c["ink3"], "a") + t(334, 266, "append", 13, c["ink2"], 500, "middle")
    b += arrow(286, 334, 382, 334, c["ink3"], "a") + t(334, 324, "recall · ask", 13, c["ink2"], 500, "middle")
    b += arrow(382, 392, 286, 392, c["blue"], "b") + t(334, 382, "entries", 13, c["blue"], 600, "middle")
    b += arrow(858, 284, 942, 284, c["blue"], "b") + arrow(942, 304, 858, 304, c["blue"], "b")
    b += arrow(858, 402, 942, 402, c["orange"], "o") + arrow(942, 422, 858, 422, c["orange"], "o")
    # footer
    b += f'<line x1="56" y1="500" x2="1148" y2="500" stroke="{c["line"]}"/>'
    for i, s in enumerate(["No index", "No embeddings", "No summaries", "No model writes any part of a recall"]):
        x = [56, 220, 420, 620][i]
        b += f'<circle cx="{x+6}" cy="530" r="5" fill="{c["blue"]}"/>' + t(x + 20, 535, s, 16, c["ink"], 500)
    return svg(1204, 566, b, c, "Savant Ledger: agents append to one record; Savant points to entries, Snap checks and routes them; the agents get the entries word for word")

def numbers(c):
    tiles = [("20 of 20", "recall questions answered with", "the right entry, at 394K tokens"), ("99.5%", "of entries in an inbox concern", "the agent that receives them"), ("12%", "of the record is all a working", "agent reads to stay up to date"), ("$0.42", "routes 1,333 entries to 48", "agents: 94,643 decisions")]
    b = ""
    for i, (v, l1, l2) in enumerate(tiles):
        x = 24 + i * 290
        b += box(x, 24, 274, 148, c["card"], c["line"])
        b += t(x + 22, 84, v, 44, c["ink"], 700)
        b += t(x + 22, 118, l1, 14.5, c["ink2"]) + t(x + 22, 138, l2, 14.5, c["ink2"])
    return svg(1204, 196, b, c, "Results: 20 of 20 recall questions right; 99.5 percent of inbox entries concern the agent; an agent reads 12 percent of the record; routing 1,333 entries to 48 agents cost 42 cents")

def bars(c):
    b = ""
    def panel(x, title, sub, rows, maxv, unit):
        s = t(x, 50, title, 19, c["ink"], 700) + t(x, 74, sub, 14, c["ink2"])
        W = 300
        for i, (name, v, lab, hot) in enumerate(rows):
            y = 104 + i * 62
            w = max(6, W * v / maxv)
            s += t(x, y + 16, name, 14.5, c["ink"], 500)
            s += f'<rect x="{x}" y="{y+26}" width="{W}" height="18" rx="4" fill="{c["track"]}"/>'
            s += f'<path d="M{x} {y+26}h{w-4}a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4h-{w-4}z" fill="{c["blue"] if hot else c["ink3"]}"/>'
            s += t(x + W + 14, y + 41, lab, 15, c["ink"], 600)
        return s
    b += panel(40, "What one agent reads", "Tokens, on a record of 1,333 entries", [("Its inbox", 46500, "46,500", True), ("Everything", 377300, "377,300", False)], 377300, "")
    b += panel(640, "Finding a planted note", "Of 12 notes on a 300K-token record, asked for in words they do not use", [("Savant Ledger", 11, "11 of 12", True), ("Word search (BM25)", 1, "1 of 12", False)], 12, "")
    b += f'<line x1="602" y1="34" x2="602" y2="226" stroke="{c["line"]}"/>'
    return svg(1204, 250, b, c, "An agent reads 46,500 tokens from its inbox against 377,300 for everything. Asked for in words the notes do not use, the ledger found 11 of 12 planted notes, word search found 1.")

for name, fn in [("hero", hero), ("numbers", numbers), ("bars", bars)]:
    for mode in ("light", "dark"):
        open(f"{out}/{name}-{mode}.svg", "w").write(fn(T[mode]))
