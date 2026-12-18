import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { permissions, profiles, rolePermissions, roles } from '../db/schema.ts';

// Ephemeral HMAC key fallback when SESSION_SECRET is unset (never hardcoded)
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSecret(): string {
  return process.env['SESSION_SECRET'] || EPHEMERAL_SECRET;
}

export interface AuthenticatedProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  roleId: number | null;
  roleName: string;
  isActive: boolean;
  avatarUrl: string | null;
  permissions: string[];
}

export interface AuthRequest extends Request {
  profile?: AuthenticatedProfile;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function signStaffToken(profileId: number, email: string): string {
  const exp = Date.now() + 1000 * 60 * 60 * 12; // 12 hours
  const payload = Buffer.from(JSON.stringify({ sub: profileId, email, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  return `st_${payload}.${sig}`;
}

export function verifyStaffToken(token: string): { sub: number; email: string } | null {
  if (!token.startsWith('st_')) return null;
  const body = token.slice(3);
  const parts = body.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.sub !== 'number' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return { sub: parsed.sub, email: String(parsed.email || '') };
  } catch {
    return null;
  }
}

export const ALL_PERMISSIONS: Array<{ code: string; label: string; module: string; description: string }> = [
  { code: 'dashboard.view', label: 'Voir le tableau de bord', module: 'Tableau de bord', description: 'Accès aux indicateurs et graphiques globaux' },
  { code: 'products.view', label: 'Consulter les produits', module: 'Produits', description: 'Voir le catalogue et les fiches produits' },
  { code: 'products.manage', label: 'Gérer les produits', module: 'Produits', description: 'Créer, modifier, importer/exporter et supprimer des produits' },
  { code: 'stock.view', label: 'Consulter le stock', module: 'Stock', description: 'Voir les niveaux et historiques de mouvements' },
  { code: 'stock.adjust', label: 'Ajuster et transférer le stock', module: 'Stock', description: 'Effectuer entrées, sorties, corrections et transferts' },
  { code: 'purchases.view', label: 'Consulter les achats', module: 'Achats', description: 'Voir les bons de commande et factures fournisseurs' },
  { code: 'purchases.manage', label: 'Gérer les achats', module: 'Achats', description: 'Créer, confirmer, réceptionner et annuler les achats' },
  { code: 'sales.view', label: 'Consulter les ventes', module: 'Ventes', description: 'Voir les factures clients et historiques' },
  { code: 'sales.manage', label: 'Gérer les ventes', module: 'Ventes', description: 'Créer, confirmer, encaisser et annuler les ventes' },
  { code: 'sales.oversell', label: 'Vendre sans stock suffisant', module: 'Ventes', description: 'Autorisation exceptionnelle de vente hors stock disponible' },
  { code: 'customers.manage', label: 'Gérer les clients', module: 'Clients', description: 'Créer, modifier et consulter les comptes clients' },
  { code: 'suppliers.manage', label: 'Gérer les fournisseurs', module: 'Fournisseurs', description: 'Créer, modifier et consulter les fournisseurs' },
  { code: 'finance.view', label: 'Consulter les finances', module: 'Finances', description: 'Voir trésorerie, paiements, dettes et dépenses' },
  { code: 'finance.manage', label: 'Gérer paiements et dépenses', module: 'Finances', description: 'Enregistrer paiements et dépenses opérationnelles' },
  { code: 'warehouses.manage', label: 'Gérer les entrepôts', module: 'Entrepôts', description: 'Créer et configurer les dépôts et transferts' },
  { code: 'documents.view', label: 'Consulter les documents', module: 'Documents IA', description: 'Prévisualiser et télécharger les pièces jointes' },
  { code: 'documents.scan', label: 'Scanner et analyser par IA', module: 'Documents IA', description: 'Téléverser des documents et lancer l’OCR Gemini Vision' },
  { code: 'documents.delete', label: 'Supprimer des documents', module: 'Documents IA', description: 'Supprimer définitivement des documents archivés' },
  { code: 'reports.export', label: 'Exporter les rapports', module: 'Rapports', description: 'Générer et exporter les états PDF, Excel et CSV' },
  { code: 'users.manage', label: 'Administrer les utilisateurs', module: 'Administration', description: 'Créer des comptes, assigner rôles/permissions et voir les logs' },
];

let rbacReadyPromise: Promise<void> | null = null;

export async function ensureRbacDefaults(): Promise<void> {
  if (rbacReadyPromise) return rbacReadyPromise;

  rbacReadyPromise = (async () => {
    const existingRoles = await db.select().from(roles);
    if (existingRoles.length === 0) {
      await db
        .insert(roles)
        .values([
          { name: 'Administrateur', description: 'Accès complet à tous les modules, finances, sécurité et journal d’audit' },
          { name: 'Gestionnaire', description: 'Gestion complète des stocks, achats, ventes, tiers, documents IA et rapports' },
          { name: 'Employé', description: 'Opérations courantes : ventes, consultation stock, scan documents et encaissements simples' },
        ])
        .onConflictDoNothing();
    }

    await db.insert(permissions).values(ALL_PERMISSIONS).onConflictDoNothing();

    const existingMappings = await db.select({ id: rolePermissions.id }).from(rolePermissions).limit(1);
    if (existingMappings.length === 0) {
      const [allRoles, allPerms] = await Promise.all([
        db.select().from(roles),
        db.select().from(permissions),
      ]);

      const adminRole = allRoles.find((r) => r.name === 'Administrateur');
      const managerRole = allRoles.find((r) => r.name === 'Gestionnaire');
      const employeeRole = allRoles.find((r) => r.name === 'Employé');

      const mappings: Array<{ roleId: number; permissionId: number }> = [];

      if (adminRole) {
        for (const p of allPerms) {
          mappings.push({ roleId: adminRole.id, permissionId: p.id });
        }
      }
      if (managerRole) {
        const managerCodes = new Set(
          ALL_PERMISSIONS.map((p) => p.code).filter((c) => c !== 'users.manage'),
        );
        for (const p of allPerms) {
          if (managerCodes.has(p.code)) mappings.push({ roleId: managerRole.id, permissionId: p.id });
        }
      }
      if (employeeRole) {
        const employeeCodes = new Set([
          'dashboard.view',
          'products.view',
          'stock.view',
          'purchases.view',
          'sales.view',
          'sales.manage',
          'customers.manage',
          'documents.view',
          'documents.scan',
        ]);
        for (const p of allPerms) {
          if (employeeCodes.has(p.code)) mappings.push({ roleId: employeeRole.id, permissionId: p.id });
        }
      }

      if (mappings.length > 0) {
        await db.insert(rolePermissions).values(mappings).onConflictDoNothing();
      }
    }
  })().catch((err) => {
    rbacReadyPromise = null;
    throw err;
  });

  return rbacReadyPromise;
}

async function resolveProfilePermissions(roleId: number | null, roleName: string, customPerms: string[]): Promise<string[]> {
  if (roleName === 'Administrateur') {
    return ALL_PERMISSIONS.map((p) => p.code);
  }
  const rolePermRows = roleId
    ? await db
        .select({ code: permissions.code })
        .from(rolePermissions)
        .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
        .where(eq(rolePermissions.roleId, roleId))
    : [];
  const merged = new Set<string>([...rolePermRows.map((r) => r.code), ...(customPerms || [])]);
  return Array.from(merged);
}

async function syncFirebaseProfile(uid: string, email: string, name?: string, picture?: string): Promise<AuthenticatedProfile> {
  await ensureRbacDefaults();
  const normalizedEmail = email.toLowerCase().trim();

  // Check if profile already exists by uid or pre-created by admin via email
  const byUid = await db.select().from(profiles).where(eq(profiles.uid, uid)).limit(1);
  if (byUid.length > 0) {
    const p = byUid[0];
    await db
      .update(profiles)
      .set({ lastLoginAt: new Date(), avatarUrl: picture || p.avatarUrl, updatedAt: new Date() })
      .where(eq(profiles.id, p.id));
    const perms = await resolveProfilePermissions(p.roleId, p.roleName, p.customPermissions || []);
    return {
      id: p.id,
      uid: p.uid,
      email: p.email,
      fullName: p.fullName,
      phone: p.phone,
      roleId: p.roleId,
      roleName: p.roleName,
      isActive: p.isActive,
      avatarUrl: picture || p.avatarUrl,
      permissions: perms,
    };
  }

  const byEmail = await db.select().from(profiles).where(eq(profiles.email, normalizedEmail)).limit(1);
  if (byEmail.length > 0) {
    const p = byEmail[0];
    const [updated] = await db
      .update(profiles)
      .set({
        uid,
        avatarUrl: picture || p.avatarUrl,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, p.id))
      .returning();
    const perms = await resolveProfilePermissions(updated.roleId, updated.roleName, updated.customPermissions || []);
    return {
      id: updated.id,
      uid: updated.uid,
      email: updated.email,
      fullName: updated.fullName,
      phone: updated.phone,
      roleId: updated.roleId,
      roleName: updated.roleName,
      isActive: updated.isActive,
      avatarUrl: updated.avatarUrl,
      permissions: perms,
    };
  }

  // Determine initial role: first user or app owner gets Administrateur
  const countRes = await db.select({ count: sql<number>`count(*)::int` }).from(profiles);
  const existingCount = countRes[0]?.count ?? 0;
  const allRoles = await db.select().from(roles);
  const adminRole = allRoles.find((r) => r.name === 'Administrateur');
  const managerRole = allRoles.find((r) => r.name === 'Gestionnaire');

  const isFirstAdmin = existingCount === 0 || normalizedEmail === 'snssa8171@gmail.com';
  const chosenRole = isFirstAdmin ? adminRole : managerRole || adminRole;

  const [created] = await db
    .insert(profiles)
    .values({
      uid,
      email: normalizedEmail,
      fullName: name || normalizedEmail.split('@')[0],
      roleId: chosenRole?.id ?? null,
      roleName: chosenRole?.name ?? 'Administrateur',
      avatarUrl: picture || '/src/assets/images/erp_admin_avatar_1797595444114.jpg',
      isActive: true,
      lastLoginAt: new Date(),
    })
    .onConflictDoUpdate({
      target: profiles.uid,
      set: {
        email: normalizedEmail,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      },
    })
    .returning();

  const perms = await resolveProfilePermissions(created.roleId, created.roleName, created.customPermissions || []);
  return {
    id: created.id,
    uid: created.uid,
    email: created.email,
    fullName: created.fullName,
    phone: created.phone,
    roleId: created.roleId,
    roleName: created.roleName,
    isActive: created.isActive,
    avatarUrl: created.avatarUrl,
    permissions: perms,
  };
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification requise : jeton manquant.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentification requise : jeton vide.' });
    return;
  }

  try {
    if (token.startsWith('st_')) {
      const staff = verifyStaffToken(token);
      if (!staff) {
        res.status(401).json({ error: 'Session expirée ou invalide. Veuillez vous reconnecter.' });
        return;
      }
      await ensureRbacDefaults();
      const rows = await db.select().from(profiles).where(eq(profiles.id, staff.sub)).limit(1);
      if (rows.length === 0) {
        res.status(401).json({ error: 'Compte utilisateur introuvable.' });
        return;
      }
      const p = rows[0];
      if (!p.isActive) {
        res.status(403).json({ error: 'Ce compte a été désactivé par un administrateur.' });
        return;
      }
      const perms = await resolveProfilePermissions(p.roleId, p.roleName, p.customPermissions || []);
      req.profile = {
        id: p.id,
        uid: p.uid,
        email: p.email,
        fullName: p.fullName,
        phone: p.phone,
        roleId: p.roleId,
        roleName: p.roleName,
        isActive: p.isActive,
        avatarUrl: p.avatarUrl,
        permissions: perms,
      };
      next();
      return;
    }

    const decoded = await adminAuth.verifyIdToken(token);
    const profile = await syncFirebaseProfile(
      decoded.uid,
      decoded.email || `${decoded.uid}@firebase.local`,
      decoded.name,
      decoded.picture,
    );
    if (!profile.isActive) {
      res.status(403).json({ error: 'Votre compte a été désactivé par un administrateur.' });
      return;
    }
    req.profile = profile;
    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(401).json({ error: 'Session invalide ou expirée.' });
  }
};

export const requirePermission = (permissionCode: string) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.profile) {
      res.status(401).json({ error: 'Non authentifié.' });
      return;
    }
    if (req.profile.roleName === 'Administrateur' || req.profile.permissions.includes(permissionCode)) {
      next();
      return;
    }
    res.status(403).json({ error: `Permission insuffisante (${permissionCode}).` });
  };
};
