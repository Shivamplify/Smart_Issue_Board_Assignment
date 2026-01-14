"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuthState } from "@/firebase/useAuthState";

export default function HomePage() {
  const router = useRouter();
  const { user, loading } = useAuthState();

  useEffect(() => {
    if (!loading) {
      if (user) {
        router.replace("/board");
      } else {
        router.replace("/login");
      }
    }
  }, [user, loading, router]);

  return (
    <main className="flex min-h-screen items-center justify-center">
      <div className="card">
        <p>Loading Smart Issue Board...</p>
      </div>
    </main>
  );
}

