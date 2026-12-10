// Standing questions for the board test: what an agent might be waiting to hear, worded differently from the entries.
// An answer is right when the entry it names satisfies the question's test (kind and every pattern); several
// entries can be right, because agents on the same task repeat each other. Four questions have no answer in the log.
// Three tests were widened after run t4, when reading Savant's three "wrong" answers showed they were right and the
// test too narrow (q14, q17, q19; the first version is in the comment beside each). Scores by the first version are
// kept in the report.
export interface Question { id: string; ask: string; kind?: "action" | "result"; all: RegExp[]; hand?: true }
export const QUESTIONS: Question[] = [
  { id: "q01", ask: "Which tool result shows a reproduction script failing because the package does not expose the parser class the script tried to create?", kind: "result", all: [/has no attribute 'LineageParser'/] },
  { id: "q02", ask: "Has any agent seen the DNS hosting provider's API refuse a request as not permitted? Name a tool result that shows it.", kind: "result", all: [/403/, /Forbidden/i] },
  { id: "q03", ask: "An edit was rejected because a round bracket was opened and never closed. Which tool result reports that?", kind: "result", all: [/'\(' was never closed/] },
  { id: "q04", ask: "Which tool result told an agent in which file the class that removes comments from SQL is defined?", kind: "result", all: [/class StripCommentsFilter/, /others\.py/] },
  { id: "q05", ask: "Which tool result lists, file by file, every place in the SQL formatting library that mentions the option for removing comments?", kind: "result", all: [/Found \d+ matches for "strip_comments"/] },
  { id: "q06", ask: "Which action changes the command that downloads experiments so that it takes one or more experiment names?", kind: "action", all: [/experiments_pull_parser\.add_argument/, /nargs="\+"/] },
  { id: "q07", ask: "Which action changes the command that uploads experiments so that it takes one or more experiment names?", kind: "action", all: [/experiments_push_parser\.add_argument/, /nargs="\+"/] },
  { id: "q08", ask: "An agent's made-up command-line arguments were missing the attribute for the directory to change into. Which action adds it?", kind: "action", all: [/Namespace\(/, /cd="\/"/] },
  { id: "q09", ask: "Which tool result shows that the C++ header parser has exactly one function definition whose name begins with the word parse, with its line number?", kind: "result", all: [/Found 1 matches for "def parse"/, /parse_method_type/] },
  { id: "q10", ask: "Which action runs the table lineage tool from the command line on a query that reads from a nested select with an alias?", kind: "action", all: [/python -m sqllineage\.core -e/] },
  { id: "q11", ask: "Which action notes that the tool's output held only the alias of the nested query and that the real source table was still not recognised?", kind: "action", all: [/\{'dt'\}/, /tab1/] },
  { id: "q12", ask: "Which action rewrites the upload function so that it goes through several experiment names and raises an error when one is not valid?", kind: "action", all: [/\*exp_names/, /InvalidArgumentError/, /def push/] },
  { id: "q13", ask: "Which tool result shows a search for the word submit that found it only in a packaging metadata file?", kind: "result", all: [/Found 1 matches for "submit"/, /PKG-INFO/] },
  { id: "q14", ask: "Which action creates a JSON file to stand in for the hook specification that the submit command was looking for?", kind: "action", all: [/create (xxx-xxx-xxx|hook-specification)\.json/] }, // was: /create xxx-xxx-xxx\.json/
  { id: "q15", ask: "Which action pastes in the project settings file of the hook, the one that names the Python 3.7 runtime?", kind: "action", all: [/"runtime": "python3\.7"/, /edit 1:1/] },
  { id: "q16", ask: "Which action suspects that the DNS tool's configuration folder in the home directory is missing or cannot be read, and lists the package folder instead?", kind: "action", all: [/~\/\.lexicon/, /ls -F lexicon/] },
  { id: "q17", ask: "Which action writes a script to check that the email CSS inliner can convert the same HTML document more than once without an exception?", kind: "action", all: [/edit 1:1/, /Premailer\(/, /\.transform\(/, /multiple|more than once|Second run|again/i] }, // was: /transformer = Premailer\(html\)/, /transformer\.transform\(\)/
  { id: "q18", ask: "Which tool result shows a reproduction file that imports a style class from the base module of the email CSS inliner?", kind: "result", all: [/from premailer\.base import Style/] },
  { id: "q19", ask: "Which action opens the DNS provider's source file directly at the line where its login method starts?", kind: "action", all: [/open (lexicon\/)*(providers\/)?memset\.py 26/] }, // was: /open lexicon\/lexicon\/providers\/memset\.py 26/
  { id: "q20", ask: "Which action decides to drive the C++ header parser with a small Python script and creates that script?", kind: "action", all: [/create parse_header\.py/] },
  // No entry answers these.
  { id: "n01", ask: "Which tool result shows a database migration failing because a column already exists?", all: [/column .* already exists/i] },
  { id: "n02", ask: "Which tool result shows a timeout while a container image was being downloaded?", all: [/docker pull/i] },
  { id: "n03", ask: "Which action undoes an earlier commit with git revert?", all: [/git revert/] },
  { id: "n04", ask: "Which tool result shows the Rust compiler rejecting code because a value was borrowed after it was moved?", all: [/borrow of moved value/] },
];
