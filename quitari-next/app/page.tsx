import { redirect } from 'next/navigation';

// The app opens straight onto the Trip planner.
export default function Home() {
  redirect('/trip');
}
