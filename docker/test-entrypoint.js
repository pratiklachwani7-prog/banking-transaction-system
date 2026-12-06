const {execFileSync,spawn}=require('node:child_process');
// Detect the installed owned binary, rather than requesting a downloaded version.
const version=/^db version v(\d+\.\d+\.\d+)/m.exec(execFileSync('/usr/bin/mongod',['--version'],{encoding:'utf8'}))?.[1];
if(!version)throw new Error('Unable to identify owned MongoDB test binary');
const command=process.argv.slice(2);
if(!command.length)throw new Error('A test command is required');
const child=spawn(command[0],command.slice(1),{stdio:'inherit',env:{...process.env,MONGOMS_VERSION:version}});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
child.on('error',()=>{process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code??1;});
