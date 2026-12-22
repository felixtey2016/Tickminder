import type { WorkspaceRole } from './workspace-route';

type Destination = {id:string;label:string};
const shortcuts: Record<WorkspaceRole, readonly string[]> = {
  admin: ['calendar', 'schedule', 'studentRoster', 'accounts'],
  teacher: ['calendar', 'lessons', 'homework', 'classrooms'],
  student: ['calendar', 'homework', 'quizzes', 'materials'],
  parent: ['calendar', 'homework', 'learning', 'recordings'],
  pending: [],
};

// Never construct a destination from a shortcut id. Resolve against the same
// permission-filtered items as the workspace and omit every missing leaf.
export function workspaceShortcuts<T extends Destination>(role:WorkspaceRole, items:readonly T[]):T[] {
  const available = new Map(items.map(item=>[item.id,item]));
  return shortcuts[role].flatMap(id=>{
    const item=available.get(id);
    return item ? [item] : [];
  });
}

const roles:Record<WorkspaceRole,readonly [string,string]>={
  admin:['管理员','Administrator'], teacher:['老师','Teacher'],
  parent:['家长','Parent'], student:['学生','Student'], pending:['待分配','Pending'],
};
export const workspaceRoleName=(role:WorkspaceRole,zh:boolean)=>roles[role][zh?0:1];
