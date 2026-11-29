"""Print a theme_bash script that writes the given theme files (for syncing edits to the Shopify theme)."""
import sys
out = []
for f in sys.argv[1:]:
    body = open(f, encoding="utf-8").read()
    assert "NARTHA_EOF" not in body
    out.append(f"mkdir -p {f.rsplit('/',1)[0]}\ncat > {f} <<'NARTHA_EOF'\n{body}{'' if body.endswith(chr(10)) else chr(10)}NARTHA_EOF")
out.append("echo written " + " ".join(sys.argv[1:]))
sys.stdout.reconfigure(encoding="utf-8")
print("\n".join(out))
