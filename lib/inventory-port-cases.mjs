const reserve=(id,lines,status)=>({method:'POST',path:'/reservations/'+id,body:lines.map(([sku,quantity])=>({sku,quantity})),
  expected:{status,body:{}}});
const release=(id,status)=>({method:'DELETE',path:'/reservations/'+id,expected:{status,body:{}}});
const stock=body=>({method:'GET',path:'/stock',expected:{status:200,body}});

export const portSamples=[
  {id:'atomic',title:'失败时保留库存',initial:{paper:4,tape:1},steps:[
    reserve('cart',[['paper',2],['tape',2]],409),stock({paper:4,tape:1}),
    reserve('cart',[['paper',2],['tape',1]],201),stock({paper:2,tape:0})
  ]},
  {id:'identity',title:'同编号重送与冲突',initial:{paper:5,tape:3},steps:[
    reserve('cart',[['paper',2],['tape',1]],201),reserve('cart',[['tape',1],['paper',2]],201),
    reserve('cart',[['paper',1]],409),stock({paper:3,tape:2})
  ]},
  {id:'release',title:'撤销只恢复一次',initial:{tape:3},steps:[
    reserve('cart',[['tape',2]],201),release('cart',200),release('cart',200),stock({tape:3})
  ]}
];

export const portAssessment=[
  {id:'restock',skill:'atomic',title:'缺货失败与恢复后重试',initial:{label:8,clip:4},steps:[
    reserve('first',[['clip',3]],201),reserve('batch',[['label',5],['clip',4]],409),
    stock({label:8,clip:1}),release('batch',404),release('first',200),
    reserve('batch',[['label',5],['clip',4]],201),stock({label:3,clip:0})
  ]},
  {id:'conflict',skill:'identity',title:'同编号重送与冲突',initial:{label:8,clip:6,box:3},steps:[
    reserve('batch',[['label',3],['clip',2],['box',3]],201),
    reserve('batch',[['box',3],['clip',2],['label',3]],201),
    reserve('batch',[['box',2],['clip',2],['label',3]],409),
    reserve('other',[['label',5]],201),stock({label:0,clip:4,box:0})
  ]},
  {id:'released',skill:'release',title:'独立订单和重复撤销',initial:{card:7,box:4},steps:[
    reserve('a',[['card',5],['box',1]],201),reserve('b',[['box',3],['card',2]],201),
    release('a',200),release('a',200),reserve('a',[['card',5],['box',1]],409),
    stock({card:5,box:1}),release('b',200),stock({card:7,box:4})
  ]}
];

export const portTraining={
  atomic:{title:'失败编号能否重试',initial:{ink:2,card:5},steps:[
    reserve('retry',[['ink',3],['card',2]],409),stock({ink:2,card:5}),
    reserve('retry',[['ink',1],['card',2]],201),stock({ink:1,card:3})
  ],predictionStep:2,options:[201,409]},
  identity:{title:'换顺序还是换内容',initial:{ink:4,card:6},steps:[
    reserve('same',[['ink',2],['card',4]],201),reserve('same',[['card',4],['ink',2]],201),stock({ink:2,card:2})
  ],predictionStep:1,options:[201,409]},
  release:{title:'撤销后的原编号',initial:{ink:4},steps:[
    reserve('old',[['ink',2]],201),release('old',200),reserve('old',[['ink',2]],409),stock({ink:4})
  ],predictionStep:2,options:[201,409]}
};
