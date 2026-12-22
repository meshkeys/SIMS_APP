import { ApiError, errorMessage, fieldError, fieldLabel } from './errors';

const refused = (errors: { path: string; message: string }[]) =>
  new ApiError({
    status: 400,
    code: 'VALIDATION_FAILED',
    message: 'Some fields are missing or invalid.',
    problem: {
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      code: 'VALIDATION_FAILED',
      detail: 'Some fields are missing or invalid.',
      errors: errors.map((e) => ({ ...e, code: 'custom' })),
    } as never,
  });

describe('error messages', () => {
  it('names the field the server refused, and why', () => {
    expect(
      errorMessage(
        refused([
          { path: 'endTime', message: 'The meeting must end after it starts' },
        ]),
      ),
    ).toBe('End time: The meeting must end after it starts.');
  });

  it('lists several fields, one per line', () => {
    expect(
      errorMessage(
        refused([
          { path: 'title', message: 'Use at least 2 characters' },
          { path: 'attendeeIds.1', message: 'Choose one from the list' },
          { path: '', message: 'Nothing to update.' },
        ]),
      ),
    ).toBe(
      [
        'Please check:',
        '• Title: Use at least 2 characters.',
        '• Attendees (item 2): Choose one from the list.',
        '• Nothing to update.',
      ].join('\n'),
    );
  });

  it('labels fields the way people see them', () => {
    expect(fieldLabel('lines.0.claimedCompletion')).toBe('Completion (item 1)');
    expect(fieldLabel('targetValue')).toBe('Target value');
    expect(fieldLabel('benefitOwnerId')).toBe('Benefit owner');
  });

  it('finds a field’s own message to show under it', () => {
    const error = refused([
      { path: 'attendeeIds.0', message: 'Choose one from the list' },
    ]);
    expect(fieldError(error, 'attendeeIds')).toBe('Choose one from the list');
    expect(fieldError(error, 'title')).toBeUndefined();
  });

  it('keeps the server’s sentence when no field is named', () => {
    const error = new ApiError({
      status: 409,
      code: 'CONFLICT',
      message: 'Already exists',
      problem: { detail: 'A project with this name already exists.' } as never,
    });
    expect(errorMessage(error)).toBe(
      'A project with this name already exists.',
    );
  });
});
