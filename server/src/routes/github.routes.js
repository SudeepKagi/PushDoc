import Router from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { authenticate, requireAdmin } from "../middlewares/auth.middleware.js";
import {
  addRepoActivity,
  getGithubRepos,
  deactivateRepoActivity,
  fetchUserLogs,
  fetchAdminAnalytics,
  fetchAdminUsers,
  cleanUpReadme,
  reindexRepo,
} from "../controllers/github.controller.js";
const router = Router();

const userLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) =>
    req.userId ? `user:${req.userId}` : ipKeyGenerator(req.ip),
  message: { message: "User rate limit exceeded — please try again later" },
});

router.get("/getGithubRepos", authenticate, userLimiter, getGithubRepos);
router.post("/addRepoActivity", authenticate, userLimiter, addRepoActivity);
router.post(
  "/deactivateRepoActivity",
  authenticate,
  userLimiter,
  deactivateRepoActivity,
);
router.get("/fetchUserLogs", authenticate, userLimiter, fetchUserLogs);
router.get(
  "/admin/analytics",
  authenticate,
  userLimiter,
  requireAdmin,
  fetchAdminAnalytics,
);
router.get(
  "/admin/users",
  authenticate,
  userLimiter,
  requireAdmin,
  fetchAdminUsers,
);
router.post("/cleanUpReadme", authenticate, userLimiter, cleanUpReadme);
router.post("/repos/:repoId/reindex", authenticate, userLimiter, reindexRepo);

export default router;
