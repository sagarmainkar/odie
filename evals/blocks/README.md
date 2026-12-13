# Blocks eval: how well a model draws Odie's visual blocks

`scripts/blocks_eval.sh <provider>/<model>` asks 12 fixed questions through Odie's real runner (the real prompt, tools
and skills; a fresh chat each; a throwaway home with nothing from `~/.odie` but that provider's key). Each reply is
scored with the web app's own parser (`web/src/blocks/eval/score.ts`), so "dropped" means exactly what the phone would
drop. Results land in this folder, one `.json` and one `.md` per model, and the table below is redrawn. To see the
replies drawn: **#blocks → Eval** in the app.

✓ drew what the question wanted (or nothing, for a plain question) · ~ drew it but the parser dropped something ·
✗ didn't.

<!-- grid:start (scripts/blocks_eval.sh redraws this part) -->
| Question | `ollama/deepseek-v4.1-flash:1017-cloud · menu · tool` | `ollama/deepseek-v4.1-flash:1017-cloud · menu` |
|---|---|---|
| 3 phones (table) | ✓ | ✓ |
| Ooty packing (checklist) | ✓ | ✓ |
| home loan (calculator) | ✓ | ✓ |
| cafés (list) | ✓ | ✓ |
| Kyoto 2 days (timeline) | ✓ | ✓ |
| 3 SIPs (calculator/table/chart) | ✓ | ✓ |
| monsoon drive (callout) | ✓ | ✓ |
| 2 laptops (table + callout) | ✓ | ✓ |
| passport steps (checklist) | ✓ | ✓ |
| weekend trip (form) | ✓ | ✓ |
| story video (form) | ✓ | ✓ |
| Mussoorie board (upnext/calendar/tabs/table/chart/list/actions) | ✓ | ~ 1 item dropped |
| plain: capital | ✓ | ✓ |
| plain: thanks | ✓ | ✓ |
| plain: recursion | ✓ | ✓ |
| **Score** | 15 ✓ · 0 ~ · 0 ✗ of 15 | 14 ✓ · 1 ~ · 0 ✗ of 15 |
| Time, all questions | 202 s | 222 s |
| Tokens | 1147k in · 25.7k out | 1126k in · 28.6k out |
<!-- grid:end -->
