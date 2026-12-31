import { useNavigate } from "@solidjs/router";
import { onMount } from "solid-js";

import { useAuth } from "@/context/AuthContext";

// Signing out is a page rather than a button handler so that leaving the
// current page comes first: an unsaved-changes guard can cancel the navigation
// here, and the user is signed out only once it went ahead.
export default function Logout() {
  const { logout } = useAuth() as { logout: () => Promise<void> };
  const navigate = useNavigate();

  onMount(async () => {
    try {
      await logout();
    } catch (error) {
      console.error("Sign-out failed", error);
    }
    navigate("/login", { replace: true });
  });

  return null;
}
