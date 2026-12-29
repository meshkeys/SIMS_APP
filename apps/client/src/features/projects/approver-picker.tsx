import type { PersonRef } from '@sims/contracts';
import { useState } from 'react';
import { Field, Select } from '@/components/ui/form';
import { PeoplePicker } from '@/components/ui/people-picker';
import { useApiQuery } from '@/lib/api/query';

/**
 * Who approves a project's budget and resource requests (ADR-079): pick a
 * department, then someone in it, such as Finance, then the ED, Finance.
 */
export function ApproverPicker({
  value,
  onChange,
  initialPerson,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  initialPerson?: PersonRef | null;
}) {
  const departments = useApiQuery('listDepartments', {});
  const [department, setDepartment] = useState('');
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Approver’s department">
        {(c) => (
          <Select
            {...c}
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          >
            <option value="">Any department</option>
            {(departments.data ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <PeoplePicker
        label="Approver"
        value={value}
        onChange={onChange}
        departmentId={department || undefined}
        initialPerson={initialPerson}
        hint="Decides its resource requests up to the limit in Administration → Decision rights; the MD/CEO decides above it. With no approver, the MD/CEO decides."
      />
    </div>
  );
}
