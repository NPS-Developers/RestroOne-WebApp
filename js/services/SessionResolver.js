/**
 * Session & Role Resolver
 * Resolves a Firebase Auth user into a validated `UserModel` with restaurant memberships & RBAC role.
 */
import { db, firestoreSDK } from "../config/firebase.js";
import { AppRoleConstants } from "../constants/AppRoleConstants.js";
import { DEFAULT_ROLE_MAP } from "../models/StaffModel.js";
import { UserModel } from "../models/UserModel.js";
import { Logger } from "../utils/Logger.js";
import { SessionCache } from "../utils/SessionCache.js";

export class SessionResolver {
  static async resolve(user, hints = {}) {
    Logger.debug("AuthRepo", "Resolving session", {
      uid: user?.uid,
      hintRestaurantId: hints.restaurantId || "",
      hintRole: hints.role || "",
      hasStaffProfileHint: Boolean(hints.staffProfile),
    });
    const f = firestoreSDK;
    const hasProfileHint = Boolean(hints.userProfile && typeof hints.userProfile === "object");
    const cachedSession = !hasProfileHint && !hints.staffProfile ? SessionCache.get(`session_model_${user.uid}`) : null;
    if (cachedSession) {
      console.log("⚡ [WEB-DEBUG] Fast-Load: Serving resolved session from 5-min session cache (0 Firestore reads)");
      Logger.debug("AuthRepo", "Returning resolved session from 5-min SessionCache", { uid: user.uid, role: cachedSession.role });
      return new UserModel(cachedSession);
    }

    const userDocRef = f.doc(db, "users", user.uid);
    const readUserDoc = async () => {
      return f.getDoc(userDocRef).catch(async (err) => {
        if (f.getDocFromCache) {
          const cached = await f.getDocFromCache(userDocRef).catch(() => null);
          if (cached?.exists()) return cached;
        }
        Logger.warn("AuthRepo", "Failed to read users/{uid} doc", { uid: user.uid, code: err?.code, message: err?.message });
        return null;
      });
    };
    const [token, userDoc] = await Promise.all([
      user.getIdTokenResult(),
      hasProfileHint ? Promise.resolve(null) : readUserDoc(),
    ]);
    let profile = null;
    let staffDocId = "";

    if (hasProfileHint) {
      profile = hints.userProfile;
      Logger.debug("AuthRepo", "Using userProfile from authenticateUser hint", {
        uid: user.uid,
        role: profile.role || "",
        portalType: profile.portalType || "",
        restaurantId: profile.restaurantId || "",
        status: profile.status || "Active",
        isSetupComplete: profile.isSetupComplete,
      });
    } else if (userDoc?.exists()) {
      profile = userDoc.data();
      Logger.debug("AuthRepo", "Loaded users/{uid} profile", {
        uid: user.uid,
        role: profile.role || "",
        portalType: profile.portalType || "",
        restaurantId: profile.restaurantId || "",
        status: profile.status || "Active",
        isSetupComplete: profile.isSetupComplete,
      });
    } else {
      Logger.debug("AuthRepo", "No users/{uid} doc; checking staff collections", { uid: user.uid });
    }

    if (!profile) {
      const savedRid =
        typeof localStorage !== "undefined"
          ? localStorage.getItem("restroone_restaurant_id") || localStorage.getItem("restaurantId") || ""
          : "";
      const savedStaffId = typeof localStorage !== "undefined" ? localStorage.getItem("staffId") || "" : "";
      const rid = String(
        hints.restaurantId ||
          token.claims.restaurantId ||
          (Array.isArray(token.claims.restaurantIds) ? token.claims.restaurantIds[0] : "") ||
          savedRid ||
          "",
      ).trim();
      const hintStaffDocId = String(
        hints.staffProfile?.staffDocId || hints.staffProfile?.id || token.claims.staffDocId || "",
      ).trim();

      if (rid) {
        Logger.debug("AuthRepo", "Trying direct restaurant-scoped staff lookup", {
          rid,
          uid: user.uid,
          hintStaffDocId: hintStaffDocId || undefined,
        });
        const mapStaffDoc = (docSnap, source) => {
          profile = {
            ...docSnap.data(),
            restaurantId: rid,
            fullName: docSnap.data().staffName || docSnap.data().fullName,
            isVerified: true,
          };
          staffDocId = docSnap.id;
          Logger.debug("AuthRepo", `Matched staff doc via ${source}`, { rid, staffDocId, role: profile.role });
        };

        if (hintStaffDocId) {
          const byDocId = await f.getDoc(f.doc(db, "restaurants", rid, "staff", hintStaffDocId)).catch(() => null);
          if (byDocId?.exists()) mapStaffDoc(byDocId, "direct staffDocId");
        }
        if (!profile) {
          const byUidDoc = await f.getDoc(f.doc(db, "restaurants", rid, "staff", user.uid)).catch(() => null);
          if (byUidDoc?.exists()) mapStaffDoc(byUidDoc, "direct uid doc");
        }
        if (!profile) {
          const staffCol = f.collection(db, "restaurants", rid, "staff");
          const byAuthUid = await f
            .getDocs(f.query(staffCol, f.where("authUid", "==", user.uid)))
            .catch(() => ({ size: 0, docs: [] }));
          if (byAuthUid.size === 1) {
            mapStaffDoc(byAuthUid.docs[0], "authUid query");
          } else {
            const byUidField = await f
              .getDocs(f.query(staffCol, f.where("uid", "==", user.uid)))
              .catch(() => ({ size: 0, docs: [] }));
            if (byUidField.size === 1) {
              mapStaffDoc(byUidField.docs[0], "uid query");
            } else if (savedStaffId) {
              const byStaffId = await f
                .getDocs(f.query(staffCol, f.where("staffId", "==", savedStaffId)))
                .catch(() => ({ size: 0, docs: [] }));
              if (byStaffId.size === 1) mapStaffDoc(byStaffId.docs[0], "staffId query");
            }
          }
        }
      } else {
        Logger.debug("AuthRepo", "No restaurantId available for direct staff lookup", { uid: user.uid });
      }

      if (!profile && !token.claims.appRole && !token.claims.role && token.claims.admin !== true) {
        Logger.warn("AuthRepo", "No profile or claims found for user", { uid: user.uid, claims: token.claims });
        throw new Error("Account has no unique authorized staff binding. Link its Firebase UID on the backend.");
      }
      if (!profile) {
        Logger.debug("AuthRepo", "Synthesizing profile from token claims/hints", { uid: user.uid, claims: token.claims });
        profile = {
          uid: user.uid,
          fullName: user.displayName || hints.staffProfile?.staffName || "Team Member",
          status: "Active",
          isVerified: true,
          permissions: hints.staffProfile?.permissions || [],
        };
      }
    }

    const status = String(profile.status || "Active").toLowerCase();
    if (!["active", "enabled"].includes(status) || profile.isActive === false) {
      throw new Error("This account is not active");
    }
    if (profile.isVerified === false) {
      throw new Error("Account verification is incomplete");
    }

    const claimRestaurantIds = [
      token.claims.restaurantId,
      ...(Array.isArray(token.claims.restaurantIds) ? token.claims.restaurantIds : []),
    ];
    const candidateRestaurantIds = [
      ...new Set(
        [
          ...claimRestaurantIds,
          hints.restaurantId,
          ...(Array.isArray(hints.restaurantIds) ? hints.restaurantIds : []),
          profile.restaurantId,
          profile.activeRestaurantId,
          ...(Array.isArray(profile.restaurantIds) ? profile.restaurantIds : []),
          ...(Array.isArray(profile.ownedRestaurantIds) ? profile.ownedRestaurantIds : []),
        ].filter((x) => typeof x === "string" && x.trim()),
      ),
    ];

    const memberships = [];
    const memberDocs = await Promise.all(
      candidateRestaurantIds.map((restaurantId) =>
        f.getDoc(f.doc(db, "restaurants", restaurantId, "members", user.uid)).catch(() => null),
      ),
    );
    for (let i = 0; i < candidateRestaurantIds.length; i++) {
      const restaurantId = candidateRestaurantIds[i];
      const member = memberDocs[i];
      if (member?.exists() && member.data().active !== false) {
        const data = member.data();
        if (typeof data.role === "string") {
          memberships.push({ restaurantId, role: data.role.toLowerCase() });
        }
      }
    }

    let ownedRestaurantIds = [];
    if (!memberships.length && !candidateRestaurantIds.length) {
      const [byOwnerUid, byOwnerId] = await Promise.all([
        f.getDocs(f.query(f.collection(db, "restaurants"), f.where("ownerUid", "==", user.uid))).catch(() => ({ docs: [] })),
        f.getDocs(f.query(f.collection(db, "restaurants"), f.where("ownerId", "==", user.uid))).catch(() => ({ docs: [] })),
      ]);
      ownedRestaurantIds = [...new Set([...byOwnerUid.docs, ...byOwnerId.docs].map((d) => d.id))];
    }

    const portalFallbackRole =
      profile.portalType === AppRoleConstants.PORTAL_MULTI_RESTAURANT
        ? AppRoleConstants.ROLE_OWNER_MULTI
        : profile.portalType === AppRoleConstants.PORTAL_RESTAURANT
          ? AppRoleConstants.ROLE_OWNER_SINGLE
          : "";
    const profileRole = String(profile.role || hints.role || portalFallbackRole || "").toLowerCase();
    const claimRole = String(token.claims.appRole || token.claims.role || "").toLowerCase();
    const fallbackOwnerRole =
      ownedRestaurantIds.length > 1
        ? AppRoleConstants.ROLE_OWNER_MULTI
        : ownedRestaurantIds.length === 1
          ? AppRoleConstants.ROLE_OWNER_SINGLE
          : "";
    const resolvedSourceRole = claimRole || memberships[0]?.role || profileRole || fallbackOwnerRole;
    const code =
      resolvedSourceRole === "owner" && memberships.length > 1
        ? AppRoleConstants.ROLE_OWNER_MULTI
        : resolvedSourceRole;
    const role =
      token.claims.admin === true
        ? "Admin"
        : code === AppRoleConstants.ROLE_OWNER_MULTI
          ? "Owner"
          : DEFAULT_ROLE_MAP[code];

    if (!role) {
      Logger.warn("AuthRepo", "Role resolution failed", { claimRole, memberships, profileRole, fallbackOwnerRole });
      throw new Error("No valid role is assigned to this account.");
    }
    if (role === "Admin" && token.claims.admin !== true) {
      throw new Error("Global admin access requires a verified backend claim");
    }
    if (profile.uid && profile.uid !== user.uid && !staffDocId) {
      throw new Error("Profile identity does not match Firebase Auth");
    }

    const verifiedRestaurantIds = memberships.length
      ? memberships.map((m) => m.restaurantId)
      : [...new Set([...claimRestaurantIds, ...ownedRestaurantIds, ...candidateRestaurantIds].filter((x) => typeof x === "string" && x.trim()))];

    if (!verifiedRestaurantIds.length && token.claims.admin !== true && !(role === "Owner" && profile.isSetupComplete === false)) {
      Logger.warn("AuthRepo", "No restaurant linked to account", { uid: user.uid, role, candidateRestaurantIds, ownedRestaurantIds });
      throw new Error("No restaurant is linked to this account.");
    }

    const setupComplete =
      profile.isSetupComplete === true ||
      (verifiedRestaurantIds.length > 0 && profile.isSetupComplete !== false);

    const sessionModel = new UserModel({
      uid: user.uid,
      name: profile.fullName || profile.staffName || user.displayName || "Team Member",
      email: profile.email || user.email || "",
      mobile: profile.mobile || profile.phone || user.phoneNumber || "",
      role,
      sourceRole: code,
      restaurantId: verifiedRestaurantIds[0] || "",
      restaurantIds: verifiedRestaurantIds,
      staffDocId: staffDocId || profile.staffDocId || "",
      permissions: Array.isArray(profile.permissions) ? profile.permissions : [],
      isSetupComplete: setupComplete,
      isMultiOwner: code === AppRoleConstants.ROLE_OWNER_MULTI,
      globalAdmin: token.claims.admin === true,
    });
    Logger.success("AuthRepo", "Session resolved", {
      uid: sessionModel.uid,
      role: sessionModel.role,
      sourceRole: sessionModel.sourceRole,
      restaurantId: sessionModel.restaurantId,
      restaurantCount: sessionModel.restaurantIds.length,
      staffDocId: sessionModel.staffDocId || undefined,
      isSetupComplete: sessionModel.isSetupComplete,
    });
    if (!hints.staffProfile) {
      SessionCache.set(`session_model_${user.uid}`, sessionModel);
    }
    return sessionModel;
  }
}
