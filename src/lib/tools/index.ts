// LifePilot AI — Tool Registry Index
// Registers all 19 tools into a ToolRegistry instance

import { ToolRegistry } from '../agent/types';
import { readDocument, extractInvoiceData } from './document-tools';
import { saveBill, findDuplicateBill, getUpcomingBills } from './bill-tools';
import {
  getSubscription,
  compareRenewalOptions,
  calculateSavings,
  prepareSwitchForm,
} from './renewal-tools';
import { createApprovalRequest, approveAction, rejectAction } from './approval-tools';
import { createReminder } from './reminder-tools';
import { prepareTravelPlan } from './travel-tools';
import { createGroceryList, prepareGroceryCart, searchGroceryCatalog } from './grocery-tools';
import { getTaskStatus } from './task-tools';
import { executeSandboxAction, verifyAction } from './sandbox-tools';
import { writeAuditEventTool } from './audit-tools';

export const allTools = [
  readDocument,
  extractInvoiceData,
  saveBill,
  findDuplicateBill,
  getUpcomingBills,
  createReminder,
  getSubscription,
  compareRenewalOptions,
  calculateSavings,
  prepareSwitchForm,
  createApprovalRequest,
  approveAction,
  rejectAction,
  prepareTravelPlan,
  createGroceryList,
  prepareGroceryCart,
  searchGroceryCatalog,
  getTaskStatus,
  executeSandboxAction,
  verifyAction,
  writeAuditEventTool,
];

export function registerAllTools(registry: ToolRegistry): ToolRegistry {
  for (const tool of allTools) {
    if (!registry.has(tool.name)) {
      registry.register(tool);
    }
  }
  return registry;
}

export function createToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  return registerAllTools(registry);
}

export {
  readDocument,
  extractInvoiceData,
  saveBill,
  findDuplicateBill,
  getUpcomingBills,
  createReminder,
  getSubscription,
  compareRenewalOptions,
  calculateSavings,
  prepareSwitchForm,
  createApprovalRequest,
  approveAction,
  rejectAction,
  prepareTravelPlan,
  createGroceryList,
  prepareGroceryCart,
  searchGroceryCatalog,
  getTaskStatus,
  executeSandboxAction,
  verifyAction,
  writeAuditEventTool,
};
