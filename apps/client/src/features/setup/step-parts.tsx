import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/states';

/** The plan is created with the vision: the item steps need it first. */
export function NeedsVision({ onBack }: { onBack?: () => void }) {
  return (
    <Card>
      <CardBody className="flex flex-col items-start gap-3">
        <Alert tone="info">
          Save your vision first: your plan is created from it.
        </Alert>
        {onBack && (
          <Button variant="secondary" onClick={onBack}>
            Back
          </Button>
        )}
      </CardBody>
    </Card>
  );
}

export function StepLoading() {
  return (
    <>
      <output className="sr-only">Loading your plan…</output>
      <Skeleton className="h-96" />
    </>
  );
}
