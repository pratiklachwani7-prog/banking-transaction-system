const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const patterns=[['private-key',/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],['github-token',/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],['aws-access-key',/\bAKIA[0-9A-Z]{16}\b/],['database-credential',/(?:mongodb(?:\+srv)?|rediss?):\/\/[^\s/:@]+:[^\s/@]+@/]];
function scanText(text,file){const findings=[];text.split(/\r?\n/).forEach((line,index)=>{for(const[rule,pattern]of patterns)if(pattern.test(line))findings.push({file,line:index+1,rule});});return findings;}
function main(){
 const root=path.resolve(__dirname,'../..'),files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
 const findings=[];
 for(const file of new Set(files)){
  const absolute=path.resolve(root,file);if(!absolute.startsWith(root+path.sep))throw new Error('Invalid repository path');
  if(!fs.existsSync(absolute)||!fs.statSync(absolute).isFile())continue;
  const bytes=fs.readFileSync(absolute);if(bytes.includes(0))continue;
  findings.push(...scanText(bytes.toString('utf8'),file));
 }
 for(const finding of findings)console.error(`${finding.file}:${finding.line}: ${finding.rule} detected (value withheld)`);
 if(findings.length)process.exitCode=1;else console.log(`High-confidence secret scan passed (${new Set(files).size} repository files)`);
}
module.exports={scanText};if(require.main===module)main();
