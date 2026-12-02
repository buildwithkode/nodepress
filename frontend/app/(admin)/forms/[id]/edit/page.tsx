'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Skeleton } from '@/components/ui/skeleton';
import api from '@/lib/axios';
import FormBuilder, { ActionDef } from '../../_components/FormBuilder';
import { FormField, hydrateField } from '../../_components/field-types';
import { useTranslations } from 'use-intl';

export default function EditFormPage() {
  const t = useTranslations('forms');
  const params = useParams();
  const id = params?.id as string;
  const [form, setForm]     = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get(`/forms/${id}`)
      .then((res) => setForm(res.data))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!form) {
    return <p className="text-muted-foreground">{t('edit.notFound')}</p>;
  }

  // Convert stored fields back to the builder shape (options array → string, recursively)
  const fields: FormField[] = (form.fields as any[]).map(hydrateField);

  return (
    <FormBuilder
      mode="edit"
      formId={Number(id)}
      initialName={form.name}
      initialSlug={form.slug}
      initialFields={fields}
      initialActions={form.actions as ActionDef[]}
      initialActive={form.isActive}
      initialCaptchaEnabled={form.captchaEnabled}
      initialSuccessMessage={form.successMessage ?? ''}
    />
  );
}
