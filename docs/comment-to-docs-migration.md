# Comment-to-docs migration checklist

A synthesis of the sources in `clean-code-comment-resources.md` (Diataxis, ADR
guidance, rustdoc, PEP 257, Doxygen, docs-as-code). A rule of thumb, not a quote
from any one source.

## Where each comment belongs

1. **Keep in the code**: why a line is non-obvious, gotchas, invariants, API
   contracts (preconditions, postconditions, exceptions).
2. **Reference docs**: parameter and return descriptions. Keep them as doc
   comments (docstring, `///`, Javadoc, Doxygen) and generate Markdown from them.
3. **ADR or explanation page**: long design rationale, alternatives, history.
   Leave a one-line comment that links to it.
4. **How-to or tutorial**: usage walkthroughs and long examples. A short example
   can stay as a doctest.
5. **Delete**: comments that restate the code, and commented-out code (version
   control keeps history).

## Steps

1. Inventory long comments (more than 5 lines) and header comments.
2. Tag each with one of the five destinations above.
3. Put prose in `docs/` by type: `docs/reference`, `docs/how-to`,
   `docs/explanation`, `docs/adr`. Extend an existing page before creating one.
4. Replace the original comment with a one-line summary and a link.
5. Where the language has a generator (rustdoc, Sphinx, Doxygen with Doxybook2
   or Moxygen), generate reference pages from doc comments instead of copying.
6. Review doc changes in the same change as the code, so they do not drift.
7. Add a doc-coverage or link check where the project runs CI.

## Formatting reminders

- A one-line summary first, then detail. Use the language's convention (for
  example third person, "Returns ...").
- Keep a comment at the indentation of the code it describes.
- Make each comment self-contained; avoid chains of "see the comment above".
