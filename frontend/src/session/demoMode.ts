/** Explicit developer/demo entry only; regular visitors see account authentication. */
export function demoMode() {
  if (new URLSearchParams(window.location.search).get("demo") === "1") sessionStorage.setItem("trackfit.demo", "1");
  return sessionStorage.getItem("trackfit.demo") === "1";
}
