const assert = require('node:assert/strict');

async function verifyTools(page, startFinger, moveFinger, endFinger) {
  const setup = await page.evaluate(async () => {
    const game = (file, name = file) => System.get('chunks:///_virtual/' + file + '.ts')[name];
    const cc = System.get(System.resolve('cc'));
    const ui = game('UI', 'UIInGame').component;
    const level = game('levelController', 'LevelPlay');
    const food = game('PlantFoodCount').component;
    const mouse = game('Mouse');
    const square = game('Square');
    const powers = game('PowerupFingers').component;
    const sun = game('SunCount');
    const cell = column => square.getLnC(2, column);
    const css = p => __touchCss(p);
    const lawnCss = p => css({x:p.x - mouse.position.x + mouse.positionOrg.x, y:p.y - mouse.position.y + mouse.positionOrg.y});
    const plants = game('Plants', 'plants');
    const cannonType = ['coconutcannon', 'coconut', 'coconut_cannon'].find(type =>
      plants.getPlantType(type) && plants.getPlantEnumWithPropByPlantTypes(type).id === game('Plants', 'PlantEnum').CoconutCannon);
    if (!cannonType) throw Error('Coconut Cannon fixture unavailable');
    await cell(7).SpawnPlantByType(cannonType);
    const cannon = cell(7).getAllPlants().find(plant => plant.Plant_Type === cannonType);
    if (!cannon) throw Error('Coconut Cannon did not spawn');
    const foodTarget = cell(0).getAllPlants().find(plant => plant.foodable);
    if (!foodTarget || ui.cards.cardsUIUpper.length < 2) throw Error('Missing plant-food test targets');
    level.component.PowerUpsForceShow = true;
    powers.show();
    food._show();
    const fixture = window.__toolCheck = { ui, level, food, powers, sun, cannon, cell, lawnCss, css, foodTarget,
      async zombie() {
        const appearance = game('LnC', 'LnCSpawnZombieStyleEnum').appear;
        return (await cell(5).SpawnZombieByZombieType('mummy', appearance))[0];
      },
      makeSun() {
        const p = cell(8).node.worldPosition;
        const drop = game('Sunflower', 'sunflower').produceSun(25,new cc.Vec2(p.x,p.y),0,false)[0];
        drop.gravity = 0;
        drop.linearVelocity = new cc.Vec2();
        drop.bodyLinearVelocity = 0;
        this.drop = drop;
      },
      foodState() {
        return {count:food.plantFoodNum,index:ui.index,cd:ui.cards.cardsUIUpper.slice(0,2).map(card=>card.CD)};
      },
      shootCount: 0
    };
    const shoot = cannon.shootAnimation;
    cannon.shootAnimation = function (...args) { fixture.shootCount++; return shoot.apply(this, args); };
    return { cards:ui.cards.CFs.slice(0,2).map(card=>css(card.node.worldPosition)),
      plant:lawnCss(cell(0).node.worldPosition), cannon:lawnCss(cell(7).node.worldPosition) };
  });
  await page.waitForFunction(() => {
    const {food,powers} = __toolCheck;
    return Math.abs(food.node.position.y - food.oldpos.y) < 1 &&
      powers.shown && Math.abs(powers.node.position.y - powers.oldPos.y) < 1;
  },null,{timeout:15000});

  const foodPoint = await page.evaluate(()=>__toolCheck.css(__toolCheck.food.node.getChildByName('Button').worldPosition));
  const tap = point => page.touchscreen.tap(point.x,point.y);
  const foodState = () => page.evaluate(()=>__toolCheck.foodState());
  async function prepareFood(count, refresh, cooldown) {
    await page.evaluate(({count,refresh,cooldown})=>{
      const {ui,food,level} = __toolCheck;
      ui.tryChangingIndex(-1);
      food.setPlantFoodNum(count);
      level.PlantfoodRefresh = refresh;
      ui.cards.cardsUIUpper.slice(0,2).forEach((card,index)=>{
        card.CD = index === 0 ? cooldown : 40;
        card.cardUpdate(0);
      });
    },{count,refresh,cooldown});
    await tap(foodPoint);
  }
  await prepareFood(2,true,40);
  assert.equal((await foodState()).index,-3,'Plant food button did not select the tool');
  await tap(setup.cards[0]);
  const refreshed = await foodState();
  assert.equal(refreshed.count,1,'Seed refresh must consume exactly one plant food');
  assert.equal(refreshed.cd[0],0,'Tapped seed did not refresh');
  assert.ok(refreshed.cd[1]>0,'Another seed was refreshed');

  for (const scenario of [[2,true,0],[2,false,40],[0,true,40]]) {
    const [count,refresh,cooldown] = scenario;
    await prepareFood(count,refresh,cooldown);
    await tap(setup.cards[0]);
    const state = await foodState();
    assert.equal(state.count,count,'An ineligible refresh consumed plant food');
    if (cooldown) assert.ok(state.cd[0]>0,'An ineligible seed refreshed');
  }
  await prepareFood(1,true,40);
  await tap(setup.plant);
  assert.equal((await foodState()).count,0,'Plant food no longer works on a lawn plant');
  await page.evaluate(()=>__toolCheck.ui.tryChangingIndex(-1));
  console.log('PASS: real plant food refreshes only the eligible seed and still feeds a lawn plant');

  async function activatePowerup(button) {
    const points = await page.evaluate(async button=>{
      const f = __toolCheck;
      const zombie = await f.zombie();
      if (!zombie) throw Error('No target zombie for '+button);
      zombie.stunCD = 20;
      const target = f.cell(5).node.worldPosition;
      return { button:f.css(f.powers[button].node.worldPosition),
        start:f.lawnCss({x:target.x-75,y:target.y}),
        target:f.lawnCss(target) };
    },button);
    await tap(points.button);
    assert.equal((await foodState()).index,-5,button+' did not select the power-up');
    const start = button==='cherryButton' ? points.target : points.start;
    await startFinger(81,start);
    if (button!=='cherryButton') await moveFinger(81,points.target);
    await page.waitForFunction(()=>__toolCheck.powers.countDown>0,null,{timeout:5000})
      .catch(async error=>{
        const state = await page.evaluate(()=>({index:__toolCheck.ui.index,power:__toolCheck.powers.index,
          pressed:__toolCheck.powers.mousePushed,countDown:__toolCheck.powers.countDown,contacts:PvzInput.state()}));
        throw Error(button+' did not activate: '+JSON.stringify(state),{cause:error});
      });
    return points.button;
  }
  function waitForPowerupEnd() {
    return page.waitForFunction(()=>__toolCheck.powers.index===-1 && __toolCheck.ui.index===-1,null,{timeout:20000});
  }
  const results = [];
  for (const button of ['fireButton','snowButton','tossButton','zapButton','cherryButton']) {
    await activatePowerup(button);
    await endFinger(81);
    await waitForPowerupEnd();
    const shots = await page.evaluate(()=>{
      const f = __toolCheck;
      f.cannon.shooting = false;
      f.cannon.sleepCD = 0;
      return f.shootCount;
    });
    await tap(setup.cannon);
    assert.equal(await page.evaluate(()=>__toolCheck.shootCount),shots+1,
      'First tap after '+button+' did not fire the Coconut Cannon');

    const buttonPoint = await activatePowerup(button);
    // This time the original timer ends while the triggering contact is still down.
    await waitForPowerupEnd();
    await page.evaluate(()=>__toolCheck.makeSun());
    await page.waitForFunction(()=>__toolCheck.drop.collectable() && __toolCheck.drop.collectable_after(),null,{timeout:20000})
      .catch(async error=>{
        const state = await page.evaluate(()=>{
          const f = __toolCheck;
          return { collected:f.drop.collected, active:f.drop.node.activeInHierarchy,
            gameStarted:f.ui.gameStarted, tool:f.ui.index, contacts:PvzInput.state() };
        });
        throw Error('Sun fixture did not remain available after '+button+': '+JSON.stringify(state),{cause:error});
      });
    const pickup = await page.evaluate(()=>{
      const f = __toolCheck;
      return { point:f.lawnCss(f.drop.node.worldPosition), sun:f.sun.Value };
    });
    await startFinger(82,pickup.point);
    assert.ok(await page.evaluate(sun=>__toolCheck.drop.collected && __toolCheck.sun.Value===sun+25,pickup.sun),
      'First tap after '+button+' did not collect sun');
    await endFinger(81);
    await endFinger(82);

    await tap(buttonPoint);
    assert.equal((await foodState()).index,-5,button+' did not re-arm');
    // The game cancels an armed power-up on a normal right press over the lawn.
    await page.waitForFunction(()=>__toolCheck.ui.MouseClickCoolingDown<=0,null,{timeout:5000});
    await page.mouse.click(setup.cannon.x,setup.cannon.y,{button:'right'});
    await waitForPowerupEnd();
    assert.ok(await page.evaluate(()=>!__toolCheck.powers.mousePushed && PvzInput.state().length===0),
      button+' left a pressed tool or touch after cancellation');
    results.push(button);
    console.log('PASS: first-touch plant action and pickup after '+button+', including held touch and cancellation');
  }
  const shovelPoint = await page.evaluate(()=>{
    const { css } = __toolCheck;
    const shovel = System.get('chunks:///_virtual/ShovelUIController.ts').ShovelUIController.shovelUI;
    return css(shovel.uiTransform.node.worldPosition);
  });
  await tap(shovelPoint);
  assert.equal((await foodState()).index,-2,'Shovel button did not select the tool');
  await tap(setup.cannon);
  await page.waitForFunction(()=>!__toolCheck.cell(7).getAllPlants().includes(__toolCheck.cannon),null,{timeout:5000});
  console.log('PASS: ordinary shovel still removes the targeted plant');
  return { refreshed, results };
}
module.exports = { verifyTools };
