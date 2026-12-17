const root=document.documentElement;
const buttons=document.querySelectorAll('[data-theme]');
function show(name){
 root.dataset.look=name;
 for(const btn of buttons)btn.setAttribute('aria-pressed',String(btn.dataset.theme===name));
 document.querySelector('meta[name=theme-color]').content=getComputedStyle(document.querySelector('.bar')).backgroundColor;
 for(const link of document.querySelectorAll('.bar a[hreflang]')){
  const url=new URL(link.href);url.searchParams.set('look',name);link.href=url;
 }
}
for(const btn of buttons)btn.onclick=()=>{
 const url=new URL(location.href);url.searchParams.set('look',btn.dataset.theme);
 history.replaceState(null,'',url);show(btn.dataset.theme);
};
show(root.dataset.look);
const tray=document.querySelector('.chooser');
const minimise=document.createElement('button');
minimise.setAttribute('aria-label','A / B / C');
minimise.textContent='−';
minimise.onclick=()=>{
 const hidden=tray.classList.toggle('compact');
 minimise.textContent=hidden?'A / B / C':'−';
 minimise.setAttribute('aria-expanded',String(!hidden));
};
tray.append(minimise);
