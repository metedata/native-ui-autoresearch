# Native source anchors

Native source is an implementation source of truth, not something the evaluator can infer from screenshots.

For each state family, point the state map at the files, symbols, exported icon assets, color tokens, layout constants, and state logic that define it. Copying source is optional; a precise path and symbol is usually enough.

Source should answer:

- Does this state really exist?
- Which component owns it?
- Which icon or asset is intended?
- Which values are semantic tokens versus incidental rendered pixels?
- Which interaction opens, closes, focuses, hovers, records, processes, resolves, or disables it?
- Which native material or blending mode is used?

Screenshots still decide the final rendered match.

