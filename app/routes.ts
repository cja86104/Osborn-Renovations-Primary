import { type RouteConfig, route } from "@react-router/dev/routes";

export default [
  route("auth/sign-in", "routes/auth.sign-in.tsx"),
  route("auth/callback", "routes/auth.callback.tsx"),
  route("auth/sign-out", "routes/auth.sign-out.tsx"),
  route("invite/:token", "routes/invite.$token.tsx"),
] satisfies RouteConfig;
