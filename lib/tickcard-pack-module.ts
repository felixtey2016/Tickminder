export const kronikMainScript='assets/index-CjJa0ldd.js';
const commitPack='try{j(ze,Ut),T&&(ge.current=Ut.id)}';

// This checkpoint belongs to the pinned Kronik package. If the build changes,
// fail closed until its new pack finalization point has been verified.
export function requireTickCardPackAllowance(source:string) {
  const at=source.indexOf(commitPack);
  if(at===-1||at!==source.lastIndexOf(commitPack))return null;
  const guard=`const quotaError=await (window.tickCardAuthorizePack?.(o,Ut.id)??"暂时无法核对开包次数，请重试。");if(se!==qt.current)return;if(quotaError){G(quotaError),Ue("sealed");return}`;
  return source.slice(0,at)+guard+source.slice(at);
}
