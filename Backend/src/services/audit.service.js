const Audit = require('../models/audit.model');
async function recordFinancial({ transaction, actorRole, session, reason, auditId }) {
  return Audit.create([{
    ...(auditId ? {_id:auditId} : {}),
    eventKey: `financial:${transaction._id}`,
    eventType: transaction.operation === 'reversal' ? 'TRANSACTION_REVERSED' : 'TRANSACTION_COMMITTED',
    actor: transaction.actor, actorRole,
    subjectType:'transaction', subjectId:transaction._id, transaction:transaction._id,
    ...(reason ? {reason} : {}),
  }],{session});
}
module.exports={recordFinancial};
