const sample = document.querySelector('#sample');
document.querySelector('#start-sample').addEventListener('click', event => {
  event.preventDefault();
  sample.focus({ preventScroll: true });
  sample.classList.add('is-highlighted');
  sample.scrollIntoView({ block: 'nearest' });
});
sample.addEventListener('blur', () => sample.classList.remove('is-highlighted'));

const explanations = {
  payment: {
    correct: '30',
    success: '预测正确',
    mistake: '预测错误',
    solution: '正确输出是 30。',
    reason: {
      0: '0 是初始值。第一笔订单已付款，会让总数增加 30。',
      50: '你把未付款的 20 元也加进去了。第二笔的 paid 为 false，循环会跳过它。'
    }
  },
  threshold: {
    correct: 'gte',
    success: '修复正确',
    mistake: '修复有误',
    solution: '正确条件是 amount >= 30。',
    reason: {
      lt: '小于 30 元会选中不达门槛的订单。用 29、30、31 元分别代入检查。',
      eq: '只判断等于会漏掉 31 元等高于门槛的订单。满 30 元包含等于和大于。'
    }
  },
  club: {
    correct: 'confirmed',
    success: '你的答案符合规则',
    mistake: '答案有误',
    solution: '按规则，小林应该进入正式名单。',
    reason: { waiting: '两个人可以报名，阿青只占了一个名额。' }
  }
};

document.querySelectorAll('form[data-feedback]').forEach(form => {
  const { correct, success, mistake, solution, reason } = explanations[form.dataset.feedback];
  const feedback = form.querySelector('.answer');
  const status = feedback.querySelector('[role="status"]');
  const concept = feedback.querySelector('.concept');
  const title = document.createElement('strong');
  title.className = 'answer-title';
  const icon = document.createElement('span');
  icon.className = 'answer-icon';
  icon.setAttribute('aria-hidden', 'true');
  const description = document.createElement('span');
  description.className = 'answer-description';
  form.addEventListener('submit', event => {
    event.preventDefault();
    const answer = new FormData(form).get('answer');
    const passed = answer === correct;
    const firstCheck = feedback.hidden;
    feedback.hidden = false;
    feedback.dataset.outcome = passed ? 'correct' : 'incorrect';
    concept.hidden = passed;
    if (passed) concept.open = false;
    icon.textContent = passed ? '✓' : '×';
    title.replaceChildren(icon, passed ? success : mistake);
    description.textContent = passed ? solution : solution + (reason[answer] ?? '');
    status.replaceChildren(title, description);
    if (firstCheck) feedback.scrollIntoView({ block: 'nearest' });
  });
});

document.querySelector('#next-exercise').addEventListener('click', () => {
  document.querySelector('#first-exercise').hidden = true;
  document.querySelector('#second-exercise').hidden = false;
  sample.setAttribute('aria-labelledby', 'threshold-title');
  document.querySelector('#threshold-title').focus();
});

const clubButton = document.querySelector('#open-club-preview');
clubButton.addEventListener('click', () => {
  const preview = document.querySelector('#club-preview');
  preview.hidden = false;
  clubButton.setAttribute('aria-expanded', 'true');
  document.querySelector('#club-preview-title').focus();
});

fetch('/preview-visit', { method: 'POST', keepalive: true }).catch(() => {});
