const reasons={
 'rust-toolchain-unavailable':{phase:'startup',outcome:'interrupted',retryable:true},
 'rust-build-interrupted':{phase:'startup',outcome:'interrupted',retryable:true},
 'rust-build-failed':{phase:'startup',outcome:'failed',retryable:false},
 'submission-syntax':{phase:'startup',outcome:'failed',retryable:false},
 'service-start-timeout':{phase:'startup',outcome:'interrupted',retryable:true},
 'service-start-exit':{phase:'startup',outcome:'interrupted',retryable:true},
 'service-ready-invalid':{phase:'startup',outcome:'interrupted',retryable:true},
 'http-timeout':{phase:'request',outcome:'interrupted',retryable:true},
 'http-unavailable':{phase:'request',outcome:'interrupted',retryable:true},
 'http-invalid-json':{phase:'response',outcome:'failed',retryable:false}
};

export function practiceRuntimeDiagnostic(reason){
 if(typeof reason!=='string'||!Object.hasOwn(reasons,reason))return null;
 return {reason,...reasons[reason]};
}

export function practiceRuntimeOutcome(checks,runtime){
 const diagnostic=practiceRuntimeDiagnostic(runtime?.reason);
 if(diagnostic)return {passed:false,outcome:diagnostic.outcome,diagnostic};
 const passed=checks.length>0&&checks.every(item=>item.passed===true);
 return {passed,outcome:passed?'passed':'failed'};
}

export function interruptedPractice(entry){
 return entry?.outcome==='interrupted'&&practiceRuntimeDiagnostic(entry.diagnostic?.reason)?.outcome==='interrupted';
}
