"""Run the SCALE-01 dashboard + review exports. Runtime output (gitignored). No Dev DB writes."""
import json, os, sys
_H=os.path.dirname(os.path.abspath(__file__)); _R=os.path.dirname(os.path.dirname(os.path.dirname(_H)))
sys.path.insert(0, os.path.join(_R,"scripts","mobile-catalog")); sys.path.insert(0, os.path.join(_R,"scripts","mobile-catalog","global-collector"))
from scale import dashboard, review_ops
def main():
    os.chdir(_R)
    d = dashboard.build()
    r = review_ops.build({})
    print(json.dumps({"dashboard": d["kpis"], "dashboard_files": d["written"], "review_files": r["written"]}, ensure_ascii=False, indent=2)); return 0
if __name__=="__main__": raise SystemExit(main())
