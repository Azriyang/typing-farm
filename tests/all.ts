/**
 * 测试入口：按顺序加载各测试文件，最后汇总。
 * 新增测试文件时在这里加一行 import。
 */
import './core.test';
import './terrain.test';
import './minimap.test';
import './chinese.test';
import './engine.test';
import './tools.test';
import './farmland.test';
import './rooms.test';
import './crops.test';
import './facilities.test';
import './spots.test';
import './minegen.test';
import './fishing.test';
import './greenhouse.test';
import './windmill.test';
import './systems.test';
import './extras.test';
import './maprender.test';
import './scene-exits.test';
import './floating-door.test';
import './clock.test';
import { report } from './harness';

report();
