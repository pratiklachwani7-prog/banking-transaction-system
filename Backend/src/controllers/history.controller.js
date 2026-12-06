const history = require('../services/history.service');
function run(callback) { return async (req,res,next) => { try { res.set('Cache-Control','no-store'); return await callback(req,res); } catch(error) { return next(error); } }; }
function csvCell(value) {
  let text = value == null ? '':String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"','""')}"`;
}
module.exports = {
  list:run(async (req,res) => res.json(await history.list({actor:req.user,accountId:req.params.accountId,query:req.query}))),
  detail:run(async (req,res) => res.json(await history.detail({actor:req.user,transactionId:req.params.transactionId}))),
  summary:run(async (req,res) => { const {entries,...summary} = await history.statement({actor:req.user,accountId:req.params.accountId,query:req.query}); return res.json(summary); }),
  statement:run(async (req,res) => {
    const result = await history.statement({actor:req.user,accountId:req.params.accountId,query:req.query});
    if (req.query.format !== 'csv') return res.json(result);
    const lines = [['accountId','currency','openingBalancePaise','creditPaise','debitPaise','closingBalancePaise'],[result.accountId,result.currency,result.openingBalancePaise,result.creditPaise,result.debitPaise,result.closingBalancePaise],[],['ledgerId','transactionId','type','amountPaise','createdAt'],...result.entries.map(row => [row._id,row.transaction,row.type,row.amountPaise,new Date(row.createdAt).toISOString()])];
    return res.type('text/csv').attachment(`statement-${result.accountId}.csv`).send(lines.map(row => row.map(csvCell).join(',')).join('\r\n'));
  }),
  adminTransactions:run(async (req,res) => res.json(await history.list({actor:req.user,query:req.query,admin:true}))),
  auditEvents:run(async (req,res) => res.json(await history.auditEvents({actor:req.user,query:req.query}))),
};
