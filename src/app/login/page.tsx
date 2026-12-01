import { LoginForm } from "@/components/login-form";
import { loadLoginPage } from "./load";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { signupAllowed, nextPath } = await loadLoginPage((await searchParams).next);
  return <LoginForm signupAllowed={signupAllowed} nextPath={nextPath} />;
}
