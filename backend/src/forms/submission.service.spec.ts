import { SubmissionService } from './submission.service';

const FIELDS = [{ name: 'email', type: 'email', label: 'Email', required: true, unique: true }];

function setup(fields: unknown[] = FIELDS, existing: unknown[] = [], successMessage: string | null = null) {
  const prisma = {
    $queryRaw: jest.fn().mockResolvedValue(existing),
    formSubmission: { create: jest.fn().mockResolvedValue({ id: 7 }) },
  };
  const forms = { findBySlug: jest.fn().mockResolvedValue({ id: 1, fields, actions: [], captchaEnabled: false, successMessage }) };
  const actions = { queue: jest.fn().mockResolvedValue(undefined) };
  const service = new SubmissionService(prisma as any, forms as any, actions as any, {} as any);
  return { service, prisma, actions };
}

describe('SubmissionService: unique fields', () => {
  it('saves a value it has not seen', async () => {
    const { service, prisma, actions } = setup();
    const result = await service.submit('newsletter', { email: 'new@example.com' });
    expect(result).toMatchObject({ success: true, submissionId: 7 });
    expect(prisma.formSubmission.create).toHaveBeenCalledTimes(1);
    expect(actions.queue).toHaveBeenCalledTimes(1);
  });

  it('answers a repeat with success, and neither saves it nor fires actions', async () => {
    const { service, prisma, actions } = setup(FIELDS, [{ '?column?': 1 }]);
    const result = await service.submit('newsletter', { email: 'SEEN@example.com' });
    expect(result).toMatchObject({ success: true, submissionId: null });
    expect(prisma.formSubmission.create).not.toHaveBeenCalled();
    expect(actions.queue).not.toHaveBeenCalled();
  });

  it('does not look for repeats of other fields', async () => {
    const { service, prisma } = setup([{ name: 'email', type: 'email', label: 'Email' }], [{ '?column?': 1 }]);
    await service.submit('contact', { email: 'seen@example.com' });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.formSubmission.create).toHaveBeenCalledTimes(1);
  });

  it('does not treat an empty optional value as a repeat', async () => {
    const fields = [{ name: 'email', type: 'email', label: 'Email', unique: true }];
    const { service, prisma } = setup(fields, [{ '?column?': 1 }]);
    await service.submit('contact', { email: '' });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});

describe('SubmissionService: success message', () => {
  it('replies with the default when the form has none', async () => {
    const { service } = setup(FIELDS, [], '  ');
    expect(await service.submit('newsletter', { email: 'a@example.com' })).toMatchObject({ message: 'Your submission has been received.' });
  });

  it("replies with the form's own message, to repeats and the honeypot too", async () => {
    const own = 'Thanks! We will be in touch.';
    expect(await setup(FIELDS, [], own).service.submit('newsletter', { email: 'a@example.com' })).toMatchObject({ submissionId: 7, message: own });
    expect(await setup(FIELDS, [{ '?column?': 1 }], own).service.submit('newsletter', { email: 'a@example.com' })).toMatchObject({ submissionId: null, message: own });
    expect(await setup(FIELDS, [], own).service.submit('newsletter', { email: 'a@example.com', _honey: 'bot' })).toMatchObject({ submissionId: null, message: own });
  });
});

describe('SubmissionService: deleting submissions', () => {
  function del(owned: number[]) {
    const prisma = {
      formSubmission: {
        findMany: jest.fn().mockResolvedValue(owned.map((id) => ({ id }))),
        deleteMany: jest.fn().mockResolvedValue({ count: owned.length }),
      },
    };
    const forms = { findOne: jest.fn().mockResolvedValue({ id: 3 }) };
    const service = new SubmissionService(prisma as any, forms as any, {} as any, {} as any);
    return { service, prisma, forms };
  }

  it("deletes only this form's submissions, once each", async () => {
    const { service, prisma } = del([10, 11]);
    expect(await service.removeMany(3, [10, 11, 11, 99])).toEqual([10, 11]);
    expect(prisma.formSubmission.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { formId: 3, id: { in: [10, 11, 99] } },
    }));
    expect(prisma.formSubmission.deleteMany).toHaveBeenCalledWith({ where: { formId: 3, id: { in: [10, 11] } } });
  });

  it('refuses when none of the ids belong to the form', async () => {
    const { service, prisma } = del([]);
    await expect(service.removeMany(3, [99])).rejects.toThrow('Submission not found');
    expect(prisma.formSubmission.deleteMany).not.toHaveBeenCalled();
  });

  it('404s for an unknown form before touching submissions', async () => {
    const { service, prisma, forms } = del([10]);
    forms.findOne.mockRejectedValue(new Error('Form not found'));
    await expect(service.removeMany(42, [10])).rejects.toThrow('Form not found');
    expect(prisma.formSubmission.findMany).not.toHaveBeenCalled();
  });
});
