export const ADMIN_NAV_ITEMS = [
  { permission: "assistance.view", path: "/admin", label: "Assistance queue" },
  { permission: "appeal.view", path: "/admin/appeals", label: "Appeals" },
  { permission: "content.view", path: "/admin/media", label: "Media review" },
  { permission: "content.update", path: "/admin/team", label: "Team" },
  { permission: "content.update", path: "/admin/home-carousel", label: "Home carousel" },
  { permission: "assistance.approve", path: "/admin/retention", label: "Retention review" },
  { permission: "assistance.approve", path: "/admin/taleem", label: "Taleem learners" },
  { permission: "donation.view", path: "/admin/donations", label: "Donations" },
  { permission: "donation.view", path: "/admin/funds", label: "Funds ledger" },
  { permission: "notification.view", path: "/admin/notifications", label: "Notification delivery" },
  { permission: "rbac.manage", path: "/admin/performance", label: "Visitor performance" },
  { permission: "rbac.manage", path: "/admin/audit", label: "Audit history" },
  { permission: "rbac.manage", path: "/admin/staff", label: "Staff access" },
] as const;

const ADMIN_HOME_DESTINATIONS = [
  { permission: "assistance.view", path: "/admin" },
  { permission: "assistance.approve", path: "/admin/retention" },
  { permission: "appeal.view", path: "/admin/appeals" },
  { permission: "content.view", path: "/admin/media" },
  { permission: "content.update", path: "/admin/team" },
  { permission: "content.update", path: "/admin/home-carousel" },
  { permission: "donation.view", path: "/admin/donations" },
  { permission: "notification.view", path: "/admin/notifications" },
  { permission: "rbac.manage", path: "/admin/audit" },
] as const;

export function adminNavigationForPermissions(permissions: Iterable<string>) {
  const allowed = new Set(permissions);
  return ADMIN_NAV_ITEMS.filter(item => allowed.has(item.permission));
}

export function adminHomePathForPermissions(permissions: Iterable<string>) {
  const allowed = new Set(permissions);
  return ADMIN_HOME_DESTINATIONS.find(item => allowed.has(item.permission))?.path ?? "/admin/forbidden";
}


export function isAdminNavigationActive(pathname: string, path: string) {
  if (path === "/admin") return pathname === "/admin" || pathname.startsWith("/admin/requests/");
  return pathname === path || pathname.startsWith(`${path}/`);
}
