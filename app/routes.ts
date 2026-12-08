import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  index("routes/_index.tsx"),
  route("office", "routes/office.tsx", [
    index("routes/office._index.tsx"),
    route("notifications", "routes/office.notifications.tsx"),
    route("account", "routes/office.account.tsx"),
  ]),
  route("auth/sign-in", "routes/auth.sign-in.tsx"),
  route("auth/callback", "routes/auth.callback.tsx"),
  route("auth/sign-out", "routes/auth.sign-out.tsx"),
  route("invite/:token", "routes/invite.$token.tsx"),
  route("api/files/upload", "routes/api.files.upload.ts"),
  route("api/files/:id/url", "routes/api.files.$id.url.ts"),
  route("api/cron/outbound", "routes/api.cron.outbound.ts"),
] satisfies RouteConfig;
