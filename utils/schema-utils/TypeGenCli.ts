/**
 * The command line the type generators share. Each reads every schema under
 * /schema, generates one module, writes it, and reports the warnings.
 */
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";

import yargs, { Arguments, Options } from "yargs";
import { hideBin } from "yargs/helpers";

import { readSchemas, SCHEMA_DIR } from "./Loaders.js";
import {
  coerceExperimentalMode,
  DEFAULT_EXPERIMENTAL_MODE,
  EXPERIMENTAL_MODES,
  ExperimentalMode,
  RawSchemaJson,
} from "./SchemaComposer.js";

/** The options every generator takes. */
export type TypeGenOptions = {
  typePrefix?: string;
  includeDescriptions?: boolean;
  experimental?: ExperimentalMode;
};

export interface TypeGenerator {
  /** The language generated, as the messages and the help name it. */
  language: string;
  /** The extension of the file `--out` names, such as `.ts`. */
  extension: string;
  /** The default of `--prefix`, and what the help says of it. */
  prefix: { default: string; describe: string };
  /** What `--descriptions` emits, as the help says it. */
  descriptions: string;
  /** Options only this generator has. `generate` reads them from `argv`. */
  options?: { [name: string]: Options };
  generate(
    schemas: RawSchemaJson[],
    options: TypeGenOptions,
    argv: Arguments
  ): {
    source: string;
    typeNames: { [id: string]: string };
    warnings: string[];
  };
}

/** Parses the command line, generates the module and writes it to `--out`. */
export function runTypeGenerator(generator: TypeGenerator): void {
  const { language } = generator;
  yargs(hideBin(process.argv))
    .command({
      command: "$0",
      describe: `Walk /schema and write a single ${language} module of named OCF types to <out>.`,
      builder: {
        out: {
          describe: `Target ${generator.extension} file. Parent directories are created if missing.`,
          alias: "o",
          demandOption: true,
          type: "string",
        },
        prefix: { ...generator.prefix, type: "string" },
        descriptions: {
          describe: `Emit ${generator.descriptions} from schema descriptions. Use --no-descriptions to omit.`,
          type: "boolean",
          default: true,
        },
        ...generator.options,
        experimental: {
          describe:
            "How to resolve version dispatchers. 'compatibility' (default): emit a V1 | V2 | … union of every version. 'none': emit only the latest stable versioned shape. 'unstable': emit the latest alpha/beta shape (else latest stable).",
          choices: EXPERIMENTAL_MODES as unknown as string[],
          default: DEFAULT_EXPERIMENTAL_MODE,
        },
        "fail-on-warnings": {
          describe:
            "Exit non-zero if generation produces any warnings (e.g. unresolved $refs). Use as a CI guard, since the output is not committed.",
          type: "boolean",
          default: false,
        },
        verbose: {
          describe: "Print per-step progress.",
          alias: "v",
          demandOption: false,
          type: "boolean",
          default: false,
        },
      },
      handler: async (argv: Arguments) => {
        const outFile = path.resolve(process.cwd(), argv.out as string);
        const verbose = Boolean(argv.verbose);
        const experimental = coerceExperimentalMode(argv.experimental);

        if (verbose)
          console.log(`\nReading raw schemas from ${SCHEMA_DIR} ...`);
        const schemas = await readSchemas(verbose);
        if (verbose)
          console.log(
            `\nGenerating ${language} types for ${schemas.length} schemas (--experimental=${experimental}) ...`
          );
        const { source, typeNames, warnings } = generator.generate(
          schemas,
          {
            typePrefix: argv.prefix as string | undefined,
            includeDescriptions: argv.descriptions as boolean | undefined,
            experimental,
          },
          argv
        );

        await mkdir(path.dirname(outFile), { recursive: true });
        await writeFile(outFile, source);

        if (warnings.length) {
          console.warn(`\n${warnings.length} warning(s) during generation:`);
          for (const warning of warnings) console.warn(`\t• ${warning}`);
        }
        console.log(
          `Generated ${
            Object.keys(typeNames).length
          } ${language} types into ${outFile}`
        );
        if (argv.failOnWarnings && warnings.length > 0) {
          console.error(
            `\n✖ ${warnings.length} warning(s) and --fail-on-warnings is set; failing.`
          );
          process.exit(1);
        }
      },
    })
    .help()
    .alias("help", "h").argv;
}
