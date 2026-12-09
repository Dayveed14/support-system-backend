import ApiError from '../utils/ApiError.js';
import { cleanBool, cleanId, cleanString } from '../utils/validate.js';
import * as userModel from '../models/user.model.js';
import * as departmentModel from '../models/department.model.js';
import * as ticketModel from '../models/ticket.model.js';

const ORG_ROLES = ['admin', 'agent', 'requester'];

export const listUsers = (orgId) => userModel.list(orgId);

// Org admin changes a member's role, department or active status
export async function updateUser(orgId, id, { name, role, departmentId, isActive }, actingUser) {
  const userId = cleanId(id, 'user');
  const target = await userModel.findById(orgId, userId);
  if (!target) throw new ApiError(404, 'User not found.');

  const changes = {};
  if (name !== undefined) changes.name = cleanString(name, 'Name', { min: 2, max: 100 });
  if (role !== undefined) {
    if (!ORG_ROLES.includes(role)) throw new ApiError(400, 'Role must be admin, agent or requester.');
    changes.role = role;
  }
  if (departmentId !== undefined) {
    const deptId = cleanId(departmentId, 'department', { required: false });
    if (deptId && !(await departmentModel.findById(orgId, deptId))) throw new ApiError(400, 'Choose a valid department.');
    changes.departmentId = deptId;
  }
  if (isActive !== undefined) changes.isActive = cleanBool(isActive, 'isActive');

  if (userId === actingUser.id && (changes.isActive === false || (changes.role && changes.role !== 'admin'))) {
    throw new ApiError(400, 'You cannot deactivate yourself or remove your own admin role.');
  }
  const losingAdmin = target.role === 'admin' && target.isActive
    && ((changes.role && changes.role !== 'admin') || changes.isActive === false);
  if (losingAdmin && (await userModel.countActiveAdmins(orgId)) <= 1) {
    throw new ApiError(400, 'An organization must keep at least one active admin.');
  }

  await userModel.update(orgId, userId, changes);

  // Someone who can no longer work tickets should not hold any
  const noLongerStaff = changes.isActive === false || changes.role === 'requester';
  if (noLongerStaff && ['agent', 'admin'].includes(target.role)) await ticketModel.unassignAgent(orgId, userId);

  return userModel.findById(orgId, userId);
}
