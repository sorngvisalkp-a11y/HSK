(()=>{
 'use strict';
 const link=document.getElementById('hsk-home-certificate');
 if(!link||link.dataset.mounted||typeof HTMLDialogElement==='undefined')return;
 const modal=document.createElement('dialog');
 modal.className='hc-single-dialog';modal.setAttribute('aria-labelledby','hc-sample-name');
 modal.innerHTML='<div class="hc-caption"><strong id="hc-sample-name"></strong><button type="button">×</button></div><img width="1840" height="1301" alt="">';
 const close=modal.querySelector('button'),image=modal.querySelector('img');
 const labels={km:['គំរូវិញ្ញាបនបត្រ','ចុចមើលរូបធំ','បិទ'],en:['Sample certificate','Enlarge preview','Close'],zh:['证书样本','放大查看','关闭']};
 function update(){
   const [name,zoom,exit]=labels[document.documentElement.lang.split('-')[0]]||labels.en;
   link.title=zoom;link.setAttribute('aria-label',zoom+' · '+name+' HSK 1');
   modal.querySelector('strong').textContent=link.querySelector('img').alt=image.alt=name+' · HSK 1';
   close.title=exit;close.setAttribute('aria-label',exit);
 }
 document.body.append(modal);
 link.addEventListener('click',e=>{
   if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
   e.preventDefault();
   if(!image.getAttribute('src'))image.src=link.href;
   modal.showModal();close.focus();
 });
 close.onclick=()=>modal.close();
 modal.addEventListener('click',e=>{
   if(e.target!==modal)return;
   const r=modal.getBoundingClientRect();
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();
 });
 modal.addEventListener('close',()=>link.focus({preventScroll:true}));
 new MutationObserver(update).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 link.dataset.mounted='true';update();
})();
