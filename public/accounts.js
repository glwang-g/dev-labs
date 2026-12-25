import {apiFetch, useSession} from './account-api.js';

const app = document.querySelector('#app');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
async function request(url, body) {
  const response=await apiFetch(url,body===undefined ? {} : {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const result=await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

const query = new URLSearchParams(location.search);
const nextPractice = query.get('practice')==='cancel-counterexample'?'cancel-counterexample':null;
const rustRequested = query.get('view')==='rust-pi';
const courseRequested = query.get('view')==='courses';
async function openWorkspace() {
  app.innerHTML = '<p class="loading" role="status">正在准备你的实验台…</p>';
  let session;
  try {
    session = await request('/api/session');
  } catch (error) {
    app.innerHTML = `<main class="account-page">
      <h1>暂时无法打开 Knowvia</h1><p role="alert">${esc(error.message)}</p>
      <button id="session-retry">重新连接</button>
    </main>`;
    app.querySelector('#session-retry').onclick = openWorkspace;
    return;
  }
  const principal = session.principal;
  const teacher = principal?.role === 'teacher';
  const relationships = session.relationships || [];
  const selected = relationships.find(relation => relation.status === 'active' && relation.student === query.get('learner'));
  session.learnerId = teacher ? selected?.student : null;
  session.learnerName = teacher ? selected?.studentName : null;
  useSession(session);

  if(principal?.role==='admin'){
    await renderAdmin(principal);
    return;
  }

  if(session.publicRegistration){
    const studentHome=principal?.role==='student'&&!query.has('account');
    if(session.courseStudio&&(courseRequested||studentHome)&&['teacher','student'].includes(principal?.role)){
      const {showCourseStudio}=await import('./course-studio.js');
      await showCourseStudio(app,teacher);
      return;
    }
    if(principal?.role==='student'&&!query.has('account')){
      if(session.rustPi&&rustRequested){
        const {bindRustPi}=await import('./rust-pi.js');
        app.innerHTML='<main class="account-page"><nav class="actions" aria-label="工作台导航"><a class="button-link" href="/?view=javascript">JavaScript 关卡</a><strong aria-current="page">Rust × Pi 学习路线</strong><a href="/?account=1">我的账号</a></nav><div id="rust-pi-root" aria-live="polite">正在打开 Rust 练习…</div></main>';
        const key=name=>principal.id+':'+name;
        const deviceStore={getItem:name=>localStorage.getItem(key(name)),
          setItem:(name,value)=>localStorage.setItem(key(name),value),removeItem:name=>localStorage.removeItem(key(name))};
        bindRustPi({deviceStore,remote:true,async post(url,body){
          const response=await apiFetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
          const result=await response.json();
          if(!response.ok)throw new Error(result.error);
          return result;
        }});
        return;
      }
      const {showOnlineWorkbench}=await import('./online-workbench.js');
      await showOnlineWorkbench(app,principal,nextPractice,session.rustPi);
    }else render(session,principal,teacher,relationships);
    return;
  }

  if (!session.enabled || (principal && !query.has('account') && (!teacher || selected))) {
    await import('./app.js');
  } else {
    render(session, principal, teacher, relationships);
  }
}

async function renderAdmin(principal) {
  app.innerHTML=`<main class="account-page">
    <div class="intro"><div><h1>管理员工作台</h1><p>${esc(principal.name)} · 超级管理员</p></div><button id="admin-logout" type="button">退出登录</button></div>
    <section class="panel below-body"><h2>开通教师账号</h2>
      <form class="account-form" id="admin-teacher">
        <label>教师显示名<input name="name" class="text-field" required maxlength="60" autocomplete="off"></label>
        <label>教师邮箱<input name="email" type="email" class="text-field" required maxlength="254" autocomplete="off"></label>
        <label>初始密码<input name="password" type="password" class="text-field" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <button class="primary">开通教师账号</button>
      </form>
      <p>请私下把邮箱和初始密码交给教师。</p>
      <p id="admin-status" role="status"></p>
    </section>
    <section class="panel below-body"><h2>已开通的教师</h2><ul id="admin-teachers"></ul></section>
  </main>`;
  const form=app.querySelector('#admin-teacher'), status=app.querySelector('#admin-status');
  const submit=form.querySelector('button'), list=app.querySelector('#admin-teachers');
  submit.disabled=true;
  const show=teachers=>{list.innerHTML=teachers.length?teachers.map(({name,email})=>`<li>${esc(name)} · ${esc(email)}</li>`).join(''):'<li>还没有教师账号。</li>';};
  app.querySelector('#admin-logout').onclick=async()=>{
    try {await request('/api/session',{action:'logout'});location.assign('/?account=1&mode=admin');}
    catch(error){status.textContent=error.message;}
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    submit.disabled=true;
    status.textContent='正在开通…';
    try {
      const {teacher,teachers}=await request('/api/admin/teachers',Object.fromEntries(new FormData(form)));
      show(teachers);
      form.reset();
      status.textContent='已开通教师账号 '+teacher.email+'。';
    }catch(error){status.textContent=error.message;}
    finally {submit.disabled=false;}
  };
  try {show((await request('/api/admin/teachers')).teachers);}
  catch(error){status.textContent=error.message;}
  finally {submit.disabled=false;}
}

function render(session, principal, teacher, relationships) {
  const active = relationships.filter(relation => relation.status === 'active');
  const pending = relationships.filter(relation => relation.status === 'pending');
  const register = query.get('mode') === 'register';
  const adminLogin = query.get('mode') === 'admin';
  const rust = session.publicRegistration&&!session.courseStudio&&session.rustPi&&!adminLogin&&rustRequested;
  const practice = session.publicRegistration&&!session.courseStudio&&!adminLogin&&!rust?nextPractice:null;
  const course = session.courseStudio&&courseRequested&&!adminLogin;
  const lessonSuffix = course?'&amp;view=courses':rust?'&amp;view=rust-pi':practice?'&amp;practice='+practice:'';
  app.innerHTML = `<main class="account-page"><h1>${teacher?'我的学生':principal?.role==='student'?'我的账号':'进入 Knowvia'}</h1>
    <p id="account-error" role="alert"></p>
    ${!principal || principal.role==='guest' ? `<section class="panel below-body"><h2>${register?'注册学生账号':adminLogin?'管理员登录':'登录'}</h2>
      ${rust?'<p>登录后进入 Rust × Pi 学习路线。</p>':practice?'<p>进入工作台后，继续练习「取消报名后，谁该递补？」。</p>':''}
      <form id="account-auth" class="account-form">
        ${register?'<label>显示名<input class="text-field" name="name" required maxlength="60" autocomplete="name"></label>':''}
        <label>邮箱<input class="text-field" name="email" type="email" required maxlength="254" autocomplete="email"></label>
        <label>密码<input class="text-field" name="password" type="password" required minlength="10" maxlength="128" autocomplete="${register?'new-password':'current-password'}"></label>
        ${principal?.role==='guest'?'<p id="guest-preview" role="status">正在读取匿名练习…</p><label><input type="checkbox" disabled name="importGuest"> 迁移当前匿名练习至空白学生工作区</label>':''}
        <button class="primary">${register?'注册并登录':'登录'}</button>
      </form>
      <div class="actions">${adminLogin?'':'<a href="/?account=1'+(register?'':'&amp;mode=register')+lessonSuffix+'">'+(register?'已有账号，去登录':'注册学生账号')+'</a>'}
      ${session.publicRegistration?'':'<a href="/?account=1&device=1">试教设备预检</a>'}
      ${session.publicRegistration?'<a href="/workbench">返回免登录体验</a>':principal ? '<a href="/">继续匿名体验</a>' : '<button data-session="guest">匿名体验</button>'}</div>
      <p>${session.publicRegistration?'学生注册后可直接进入在线工作台。教师账号由试教组织者开通。':'匿名也可以练习。注册登录后可以选择导师。'}</p></section>`
    : `<section class="panel below-body"><p>${esc(principal.name)} · ${teacher?'教师':'学生'}</p>
      ${teacher||session.courseStudio?'':'<a href="/">进入学生工作台</a>'}
      ${session.courseStudio?`<a class="button-link" href="/?view=courses">${teacher?'课程编排':'我的课程'}</a>`:''}
      <button data-session="logout">退出登录</button></section>
      <section class="panel below-body"><h2>${teacher?'已绑定的学生':'我的老师'}</h2>
      ${teacher && active.length && !session.publicRegistration ? `<a class="button-link" href="/?learner=${encodeURIComponent(active[0].student)}&view=club-pilot">打开社团试教复盘</a>` : ''}
      ${teacher && active.length && !session.publicRegistration ? `<a href="/?learner=${encodeURIComponent(active[0].student)}&view=followups">教师跟进队列</a>` : ''}
      ${active.length ? active.map(relation=>`<p>${esc(teacher?relation.studentName:relation.teacherName)}
      ${teacher&&!session.publicRegistration?` <a href="/?learner=${encodeURIComponent(relation.student)}">进入学生记录</a>`:''}
      <button data-relation="end" data-id="${esc(relation.id)}">解除绑定</button></p>`).join('') : '<p>暂无绑定。</p>'}
      ${teacher || !active.length ? `<form class="account-form" id="account-request">
        ${teacher?'<label>已注册学生的邮箱<input name="email" class="text-field" type="email" required maxlength="254"></label>'
        : session.teachers.length ? `<label>选择教师<select name="teacherId" class="text-field">${session.teachers.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></label>` : '<p>暂无已开通的试教教师。</p>'}
        ${teacher || session.teachers.length ? `<button class="primary">${teacher?'邀请学生':'发送绑定申请'}</button>`:''}
      </form>` : ''}</section>
      <section class="panel below-body"><h2>待确认的申请</h2>
        ${pending.length ? pending.map(relation=>`<p>${esc(teacher?relation.studentName:relation.teacherName)} · ${relation.sender===principal.id?'等对方确认':'等你确认'}
          ${relation.sender!==principal.id?`<button data-relation="accept" data-id="${esc(relation.id)}">确认绑定</button>`:''}
          <button data-relation="decline" data-id="${esc(relation.id)}">${relation.sender===principal.id?'撤回':'拒绝'}</button></p>`).join('') : '<p>当前没有待确认申请。</p>'}</section>`}
  </main>`;
  if (query.has('device')) {
    const status=document.createElement('p');
    status.setAttribute('role','status');
    app.querySelector('h1').after(status);
    request('/api/device-check').then(check=>{
      status.textContent=(check.https?'HTTPS 已连接。':'当前为本机连接。')+
        (check.loggedIn?'请进入学生工作台确认场次。':'请先登录学生账号，再确认师生绑定和场次。');
    }).catch(error=>{status.textContent=error.message;});
  }
  const preview=app.querySelector('#guest-preview');
  if (preview) request('/api/guest-preview').then(data=>{
    preview.textContent='匿名练习有 '+data.attempts+' 次作答'+
      (data.clubStep===null?'':' · 社团项目进度 '+data.clubStep+'/3')+
      (data.hasClubRepository?' · 有社团 Git 仓库':'')+
      (data.hasOrderRepository?' · 有订单 Git 仓库':'')+(data.hasInventoryRepository?' · 有库存 Git 仓库':'')+
      (data.hasRoute?' · 有路线草稿或进度':'');
    app.querySelector('[name=importGuest]').disabled=false;
  }).catch(error=>{preview.textContent=error.message;});
  async function perform(url, body, destination) {
    const controls=[...app.querySelectorAll('button')];
    controls.forEach(button=>button.disabled=true);
    document.querySelector('#account-error').textContent='';
    try {
      await request(url,body);
      location.assign(destination);
    } catch (error) {
      document.querySelector('#account-error').textContent=error.message;
      controls.forEach(button=>button.disabled=false);
    }
  }
  document.querySelector('#account-auth')?.addEventListener('submit',event=>{
    event.preventDefault();
    const {importGuest,...credentials}=Object.fromEntries(new FormData(event.currentTarget));
    perform('/api/session',{...credentials,importGuest:importGuest==='on',action:register?'register':'login'},
      course?'/?view=courses':rust?'/?view=rust-pi':practice?'/?practice='+encodeURIComponent(practice):'/');
  });
  document.querySelector('#account-request')?.addEventListener('submit',event=>{
    event.preventDefault();
    perform('/api/relationships',{...Object.fromEntries(new FormData(event.currentTarget)),action:'request'},'/?account=1');
  });
  app.querySelectorAll('[data-session]').forEach(button=>button.onclick=()=>perform('/api/session',{action:button.dataset.session},'/'));
  app.querySelectorAll('[data-relation]').forEach(button=>button.onclick=()=>{
    if(button.dataset.relation==='end' && !confirm('解除后，老师将失去该学生记录的访问权限。确定解除？'))return;
    perform('/api/relationships',{action:button.dataset.relation,id:button.dataset.id},'/?account=1');
  });
}

await openWorkspace();
