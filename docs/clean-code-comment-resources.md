# Clean code and comment resources

Reading list behind the comment rules in
`skills/devops-multi-agent-team/references/comment-standards.md`. Compiled
2026-11-30 from search excerpts and page summaries, not full reads; the PDFs
were not downloaded. Treat each entry as an index, and check the source before
quoting it.

## 1. When comments are needed (and when they are not)

- UMich EECS 381, "Comments" (PDF): https://public.websites.umich.edu/~eecs381/handouts/comments.pdf
  Write comments while coding, use them as an outline of intent, and never
  restate what the code says.
- Stanford, Nick Parlante, "Documentation" (PDF): https://cs.stanford.edu/people/nick/compdocs/Documentation.pdf
  Meaningful names come first; separate abstraction comments from
  implementation comments.
- Texas A&M lab02 (PDF): https://people.engr.tamu.edu/choe/choe/courses/12summer/315/lectures/lab02.pdf
  Code Complete's commenting DOs: comment at the level of intent, and prepare
  the reader for what follows.
- Montana Tech, "Comments" (PDF): https://katie.cs.mtech.edu/classes/archive/f13/esof427/guru/comments.pdf
  "Don't comment bad code, rewrite it."
- Oracle Java Code Conventions, comments: https://www.oracle.com/java/technologies/javase/codeconventions-comments.html
  Implementation comments versus doc comments; frequent comments can signal
  code that should be rewritten.

## 2. OOP and OOD: what gets comments

- UW CSE 143 Commenting Guide (PDF): https://courses.cs.washington.edu/courses/cse143/21au/resources/143CommentingGuide.pdf
  Separate what clients of a class need from implementation details; document
  every parameter and its effect.
- SDSU CS 535, "Comments, Class Invariants, etc." (PDF): https://eli.sdsu.edu/courses/fall08/cs535/notes/MoreComments.pdf
  Class invariants and magic numbers.
- UMBC coding standards: https://courses.cs.umbc.edu/202/fall13/projects/coding-standards.shtml
  A method comment is a contract with preconditions; class invariants go in
  the class header.
- Purdue CS307 Javadoc slides (PDF): https://www.cs.purdue.edu/homes/cs307/slides/lecture9_2up.pdf
  Where Javadoc comments go on classes, fields, constructors and methods.

Worth a comment in OOP/OOD: classes and interfaces (purpose, invariants); public
methods (preconditions, postconditions, exceptions); non-obvious fields; tricky
implementation spots (the why).

## 3. Formatting comments by what they describe

- Google C++ Style Guide (PDF): https://chenweixiang.github.io/docs/Google_C++_Style_Guide.pdf
  Separate rules for file, class, function, variable and implementation
  comments, plus TODO and deprecation comments.
- Google Java Style Guide (PDF, 2014 snapshot): https://forge.ispras.ru/attachments/download/3200/google-styleguide-googlecode-com.pdf
  Javadoc formatting and the summary fragment.
- Oracle Java Code Conventions, comments: see section 1.

## 4. General clean-code standards

- A Guide to Coding Style, Justus Piater (PDF): https://iis.uibk.ac.at/public/piater/courses/Coding-Style/Coding-Style.pdf
  Naming, commenting and clarity for C, C++ and Java.
- CTU Prague, Clean Code lecture (PDF): https://cw.fel.cvut.cz/wiki/_media/courses/be5b33prg/lectures/lec07-cleancode.pdf
  Clean code with PEP 8 and PEP 257 docstrings.
- Robert C. Martin, *Clean Code* (book; no primary link, only third-party summaries were found).

## 5. Comment standards by language

- Rust RFC 505, API comment conventions: https://rust-lang.github.io/rfcs/0505-api-comment-conventions.html
  Prefer line comments; a summary line that is a punctuated, third-person
  sentence ("Returns ..."). Amended by RFC 1574.
- The rustdoc book, how to write documentation: https://doc.rust-lang.org/rustdoc/how-to-write-documentation.html
  Doc comments use CommonMark; public items are documented; examples run as tests.
- PEP 257, Docstring Conventions: https://peps.python.org/pep-0257/
  The high-level structure of docstrings, without prescribing markup.
- Real Python, "How to Write Docstrings in Python": https://realpython.com/how-to-write-docstrings-in-python/
  reStructuredText, Google, NumPy and doctest formats, and their pitfalls.
- Doxygen, Markdown support: https://doxygen.nl/manual/markdown.html
  Markdown inside Doxygen comments and the supported extensions.

## 6. Where to put what: comment or docs

- Diataxis: https://diataxis.fr/
  Tutorials, how-to guides, reference and explanation are separate; mixing them
  is a common source of bad docs.
- Martin Fowler, Architecture Decision Record: https://www.martinfowler.com/bliki/ArchitectureDecisionRecord.html
  Decision records kept in the repository, commonly under `doc/adr`.
- Reverb, "Documenting architecture decisions, the Reverb way": https://product.reverb.com/documenting-architecture-decisions-the-reverb-way-a3563bb24bd0
  Markdown in the repo; document decisions, not state; link ADRs from code comments.
- Sourcegraph, "Documentation as code": https://sourcegraph.com/blog/documentation-as-code
  Markdown or AsciiDoc in version control, reviewed through pull requests.
- Docsio, "How to document code": https://docsio.co/blog/how-to-document-code
  Reference docs generated from docstrings; prose kept as Markdown beside the code.

## 7. Tools that move comments into Markdown

- Doxybook2: https://github.com/matusnovak/doxybook2 (Doxygen XML to Markdown for MkDocs, Hugo, VuePress, GitBook)
- Moxygen: https://github.com/sourcey/moxygen (Doxygen XML to Markdown, one or many pages)
- Doxydown: https://github.com/vstakhov/doxydown (Doxygen-style comments from C, Lua, SQL and Perl to Markdown)
- doxygen-bindgen: https://docs.rs/crate/doxygen-bindgen/0.1.1/source/README.md (Doxygen to Rustdoc Markdown)
- source2adoc: https://github.com/sommerfeld-io/source2adoc (AsciiDoc from file-header comments)
