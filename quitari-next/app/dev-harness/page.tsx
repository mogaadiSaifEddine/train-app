import { notFound } from 'next/navigation';
import { HarnessClient } from './harness-client';

// Dev-only page for the shared components. It is never served in production builds.
export default function DevHarnessPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <HarnessClient />;
}
