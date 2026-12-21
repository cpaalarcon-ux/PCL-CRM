// Load code only for an explicit area navigation. Share concurrent imports,
// remember fulfilled modules, and allow transient failed imports to retry.
export function createAreaLoader(loaders){
 const pending=new Map();
 return {
  load(area){
   if(!Object.hasOwn(loaders,area))return Promise.resolve(null);
   if(pending.has(area))return pending.get(area);
   const work=Promise.resolve().then(loaders[area]).catch(error=>{
    pending.delete(area);throw error;
   });
   pending.set(area,work);return work;
  }
 };
}
