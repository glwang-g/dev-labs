const event = (capacity, confirmed, waiting = []) => ({ capacity, confirmed, waiting });
const sample = event(2, ['阿青']);
const signupCases = [
  { name: '最后一个名额', args: [sample, '小林'], expected: event(2, ['阿青', '小林']) },
  {
    name: '满员后加入候补',
    args: [event(2, ['阿青', '小雨'], ['周周']), '小贺'],
    expected: event(2, ['阿青', '小雨'], ['周周', '小贺'])
  },
  { name: '还有多个名额', args: [event(4, []), '阿晨'], expected: event(4, ['阿晨']) }
];

function cancelCase(activity, name, caseName = '取消与候补递补') {
  const confirmed = activity.confirmed.filter(person => person !== name);
  const waiting = [...activity.waiting];
  if (confirmed.length < activity.confirmed.length && waiting.length) confirmed.push(waiting.shift());
  return { name: caseName, args: [activity, name], expected: event(activity.capacity, confirmed, waiting) };
}

const cancelCases = [
  cancelCase(event(2, ['小雨', '周周'], ['阿青', '小林']), '小雨'),
  cancelCase(event(1, ['阿青']), '阿青', '没有候补时取消'),
  cancelCase(event(1, ['阿青'], ['小林']), '小周', '取消者不在正式名单')
];

module.exports = { event, sample, signupCases, cancelCase, cancelCases };
