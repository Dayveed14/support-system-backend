import ApiError from '../utils/ApiError.js';
import * as moduleModel from '../models/module.model.js';

// Blocks a route unless the caller's organization has the module switched on.
// Must run after requireOrgMember or requireApiKey (both set req.orgId).
export const requireModule = (moduleKey) => async (req, res, next) => {
  try {
    if (!req.orgId) return next(new ApiError(403, 'Organization context missing.'));
    if (!(await moduleModel.isEnabled(req.orgId, moduleKey))) {
      return next(new ApiError(403, `The ${moduleKey} module is not enabled for your organization.`));
    }
    return next();
  } catch (error) {
    return next(error);
  }
};
