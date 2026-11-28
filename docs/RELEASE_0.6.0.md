# Release 0.6.0 notes (X Assist)
## Test results (sandbox with synthetic pasted text, not real X pages, not a browser)
- Parser: a diverse 24-post sample gives 24 posts, 24 authors, no warnings; a shill-style sample (2 accounts, repeated wording, rocket/100x/gem language) gives warnings for few authors, near-identical posts, top-author share and promotional wording; blank-line fallback and garbage input are handled without errors.
- Manual snapshots: marked capped, unknown fields shown as n/a, neutral baseline when history is too short; a diverse paste scores WATCH with Low confidence and a shill paste scores lower with penalties. Render smoke test of X Assist, Early Attention, Hunter and token detail: no exception.
## Not tested
Real x.com copy-paste formats (the parser assumes a handle line followed by a time token and may need adjusting), X search operators (X's own, may change), mobile layout.
## Rollback
Promote the previous Vercel deployment (0.5.0) or redeploy tag v0.5.0. Manual snapshots are stored in the same `soc` record and are ignored by older versions' scoring only if their fields are missing; clear site data if anything looks odd.
