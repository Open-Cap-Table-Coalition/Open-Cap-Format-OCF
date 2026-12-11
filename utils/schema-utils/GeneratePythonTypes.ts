#!/usr/bin/env node
/**
 * `npm run schema:gen-python-types -- --out <file.py> [--prefix OCF] [--no-descriptions] [--fail-on-warnings]`
 *
 * Walks every `.schema.json` under `/schema` and emits a single Python module
 * declaring a named type for every OCF schema (see `PythonGenerator`). It is
 * the Python counterpart of `schema:gen-types`.
 */
import { generatePython } from "./PythonGenerator.js";
import { runTypeGenerator } from "./TypeGenCli.js";

runTypeGenerator({
  language: "Python",
  extension: ".py",
  prefix: {
    default: "",
    describe:
      'Prefix for every generated type name. None by default, since a Python module is its own namespace. Pass "OCF" for the names the TypeScript types use.',
  },
  descriptions: "docstrings",
  generate: generatePython,
});
