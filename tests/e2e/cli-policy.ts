const safeBooleanOptions = new Set([
  "--debug",
  "--headed",
  "--last-failed",
  "--list",
  "--pass-with-no-tests",
  "--quiet",
  "-x",
]);

const safeValueOptions = new Set([
  "--global-timeout",
  "--grep",
  "--grep-invert",
  "--max-failures",
  "--project",
  "--repeat-each",
  "--retries",
  "--shard",
  "--timeout",
  "--workers",
  "-g",
  "-j",
]);

const forbiddenOptions = new Set([
  "--config",
  "--output",
  "--reporter",
  "--snapshot-path-template",
  "--test-list",
  "--test-list-invert",
  "--update-snapshots",
  "--update-source-method",
  "-c",
]);

function splitOption(argument: string): { name: string; inlineValue?: string } {
  const equals = argument.indexOf("=");
  if (equals === -1) return { name: argument };
  return {
    name: argument.slice(0, equals),
    inlineValue: argument.slice(equals + 1),
  };
}

function rejectOption(name: string): never {
  throw new Error(
    `Playwright option ${name} is not allowed by the isolated E2E runner`,
  );
}

export function validatePlaywrightArguments(arguments_: string[]): string[] {
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === "--") break;
    if (!argument.startsWith("-")) continue;

    const { name, inlineValue } = splitOption(argument);
    if (forbiddenOptions.has(name)) rejectOption(name);
    if (safeBooleanOptions.has(name)) {
      if (inlineValue !== undefined) rejectOption(name);
      continue;
    }
    if (safeValueOptions.has(name)) {
      if (inlineValue !== undefined) {
        if (!inlineValue) rejectOption(name);
        continue;
      }
      const value = arguments_[index + 1];
      if (value === undefined || value === "--") rejectOption(name);
      index += 1;
      continue;
    }
    rejectOption(name);
  }

  return [...arguments_];
}
