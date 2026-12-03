import { ActivityReportClient } from '@/components/ActivityReportClient';
import { getSession } from '@/lib/session';
import { redirect } from 'next/navigation';

export default async function ActivityPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  return <ActivityReportClient hotelId={session.hotelId} />;
}
