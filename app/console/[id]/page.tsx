import { Suspense } from "react";
import DatabaseManager from "./_components/DatabaseManager";

export default function DatabasePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<main className="grid min-h-screen place-items-center bg-slate-100 text-sm text-slate-500">Đang mở trình quản lý...</main>}>
      <ResolvedDatabasePage params={params} />
    </Suspense>
  );
}

async function ResolvedDatabasePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DatabaseManager key={id} id={id} />;
}
