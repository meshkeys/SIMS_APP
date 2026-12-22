import { z } from 'zod';

/**
 * Plain-English validation messages, for the server's answers and the web
 * app's forms alike. A schema's own message (a refine's, or one given to a
 * check) always wins; these replace zod's defaults, such as "Too small:
 * expected string to have >=2 characters".
 */
type Issue = Parameters<NonNullable<z.core.$ZodConfig['customError']>>[0];

const things = (n: number | bigint, one: string, many = `${one}s`) =>
  `${n} ${Number(n) === 1 ? one : many}`;

export function friendlyMessage(issue: Issue): string | undefined {
  const i = issue as Issue & Record<string, unknown>;
  switch (issue.code) {
    case 'invalid_type':
      if (i.input === undefined || i.input === null) return 'This is required';
      if (i.expected === 'number' || i.expected === 'int')
        return 'Enter a number';
      if (i.expected === 'boolean') return 'Choose yes or no';
      if (i.expected === 'array') return 'Choose at least one';
      if (i.expected === 'string') return 'Enter some text';
      return 'This is not valid';
    case 'too_small': {
      const min = i.minimum as number | bigint;
      const exact = i.inclusive === false;
      if (i.origin === 'string')
        return Number(min) === 1
          ? 'This is required'
          : `Use at least ${things(min, 'character')}`;
      if (i.origin === 'array' || i.origin === 'set')
        return Number(min) === 1
          ? 'Add at least one'
          : `Add at least ${String(min)}`;
      if (i.origin === 'date') return 'This date is too early';
      return exact
        ? `Must be more than ${String(min)}`
        : `Must be ${String(min)} or more`;
    }
    case 'too_big': {
      const max = i.maximum as number | bigint;
      const exact = i.inclusive === false;
      if (i.origin === 'string')
        return `Use at most ${things(max, 'character')}`;
      if (i.origin === 'array' || i.origin === 'set')
        return `Choose at most ${String(max)}`;
      if (i.origin === 'date') return 'This date is too late';
      return exact
        ? `Must be less than ${String(max)}`
        : `Must be ${String(max)} or less`;
    }
    case 'invalid_format':
      switch (i.format) {
        case 'email':
          return 'Enter an email address, like name@example.com';
        case 'uuid':
        case 'guid':
          return 'Choose one from the list';
        case 'date':
          return 'Enter a date, like 31/12/2026';
        case 'datetime':
          return 'Enter a date and time';
        case 'url':
          return 'Enter a web address, like https://example.com';
        default:
          return 'This is not in the right format';
      }
    case 'invalid_value':
      return 'Choose one of the options';
    case 'not_multiple_of':
      return `Use steps of ${String(i.divisor)}`;
    case 'unrecognized_keys':
      return 'Contains something not expected';
    case 'invalid_union':
      return 'This is not valid';
    default:
      return undefined;
  }
}

z.config({ customError: friendlyMessage });
