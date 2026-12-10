/**
 * How a role's country (pays) visibility is resolved — mirrors the backend
 * PaysScopeMode enum and the CK_Roles_PaysScopeMode check constraint (V74).
 *
 * OWN  — each holder sees only their own country. Correct for a role shared across
 *        countries, e.g. "Responsable GC" held by Tunisian AND Egyptian users.
 * LIST — every holder sees the same `paysScope` countries, whatever their own.
 * ALL  — no country filter at all.
 */
export type PaysScopeMode = 'OWN' | 'LIST' | 'ALL';

export interface RoleListItem {
  id: number;
  frenchName: string;
  /** Null when the role has no English name — shown via `roleLabel()`. */
  englishName?: string | null;
  parentRoleId: number | null;
  parentRoleName: string | null;
  /** Legacy flag, kept in sync server-side with paysScopeMode === 'ALL'. */
  showAll: boolean;
  paysScopeMode: PaysScopeMode;
  /** Country ids. Only meaningful when paysScopeMode is 'LIST'. */
  paysScope: number[];
  permissions: string[];        // full permission list (from existing API response)
  permissionCount: number;
  userCount: number;
}

/** One line of GET /api/hr/admin/roles/options — what a role picker needs (review RH-050). */
export interface RoleOption {
  id: number;
  frenchName: string;
  englishName?: string | null;
  userCount: number;
}

/** `description`: what the code lets a person do (generated from daf360-permissions-review/registry.json). */
export interface PermissionCodeItem { code: string; label: string; description?: string; }
export interface PermissionGroup    { groupName: string; permissions: PermissionCodeItem[]; }

export interface CreateRoleRequest {
  frenchName: string;
  englishName?: string | null;
  parentRoleId?: number | null;
  showAll?: boolean;
  paysScopeMode?: PaysScopeMode;
  paysScope?: number[];
  permissions?: string[];
}

export interface UpdateRoleRequest {
  frenchName?: string;
  /** Omit to leave untouched; '' clears it. */
  englishName?: string;
  parentRoleId?: number | null;
  showAll?: boolean;
  paysScopeMode?: PaysScopeMode;
  /** Omit to leave the country list untouched; [] clears it. */
  paysScope?: number[];
  /** Required by the backend to rename a role that still has users assigned. */
  forceRename?: boolean;
}

export interface RoleUserItem {
  userId: number;
  fullName: string;
  email: string;
  paysId: number;
  paysLabel: string | null;
  /** English entity label; null when absent (then paysLabel is shown). */
  paysLabelEn?: string | null;
  currentRoleName: string | null;  // populated in search results only
  /** English name of currentRoleName; null when the role has none. */
  currentRoleNameEn?: string | null;
}

/** Subset of GET /api/hr/ref/pays used for the country picker. */
export interface PaysOption {
  id: number;
  isoCode: string | null;
  frenchLabel: string | null;
}
