describe('qmDial (the rotary number picker)', function() {
  'use strict';
  var root, compile, scope, host, ctrl;

  beforeEach(function() {
    angular.mock.module('quoteManagement');
    angular.mock.inject(function($rootScope, $compile, $templateCache) {
      root = $rootScope; compile = $compile;
      ['login/login', 'quote-list/quote-list', 'quote-detail/quote-detail', 'support-tickets/support-tickets', 'access/access', 'embed/embed'].forEach(function(path) {
        $templateCache.put('app/components/' + path + '.html', '<div></div>');
      });
    });
    scope = root.$new();
    scope.value = 25; scope.committed = 0; scope.marks = [10, 25, 50, 75, 100];
    scope.change = function(v) { scope.value = v; };
    host = document.createElement('div');
    host.innerHTML = '<qm-dial value="value" min="1" max="100" marks="marks" label="Quotes" unit="quotes" on-change="change(value)" on-commit="committed = committed + 1"></qm-dial>';
    document.body.appendChild(host);
    compile(host)(scope);
    root.$digest();
    ctrl = angular.element(host.querySelector('qm-dial')).controller('qmDial');
  });
  afterEach(function() { scope.$destroy(); host.remove(); });

  function key(name, target) {
    var event = { key: name, target: target || host.querySelector('.qm-dial-face'), preventDefault: jasmine.createSpy('prevent') };
    ctrl.keydown(event); root.$digest();
    return event;
  }

  it('is a slider for assistive technology, with the number in the middle', function() {
    var face = host.querySelector('.qm-dial-face');
    expect(face.getAttribute('role')).toBe('slider');
    expect(face.getAttribute('tabindex')).toBe('0');
    expect(face.getAttribute('aria-valuemin')).toBe('1');
    expect(face.getAttribute('aria-valuemax')).toBe('100');
    expect(face.getAttribute('aria-valuenow')).toBe('25');
    expect(face.getAttribute('aria-valuetext')).toBe('25 quotes');
    expect(host.querySelector('.qm-dial-input').value).toBe('25');
    expect(host.querySelectorAll('.qm-dial-mark').length).toBe(5);
  });

  it('moves with the arrow keys, Page Up and Down, Home and End, and stays inside the range', function() {
    key('ArrowUp'); expect(scope.value).toBe(26);
    key('ArrowRight'); expect(scope.value).toBe(27);
    key('ArrowDown'); key('ArrowLeft'); expect(scope.value).toBe(25);
    key('PageUp'); expect(scope.value).toBe(35);
    key('PageDown'); key('PageDown'); key('PageDown'); expect(scope.value).toBe(5);
    key('Home'); expect(scope.value).toBe(1);
    key('ArrowDown'); expect(scope.value).toBe(1);
    key('End'); expect(scope.value).toBe(100);
    key('ArrowUp'); expect(scope.value).toBe(100);
    var prevented = key('ArrowUp');
    expect(prevented.preventDefault).toHaveBeenCalled();
  });

  it('asks the parent to commit on Enter, from the dial or from the number box', function() {
    key('Enter'); expect(scope.committed).toBe(1);
    ctrl.inputKeydown({ key: 'Enter', preventDefault: function() {}, stopPropagation: function() {} }); root.$digest();
    expect(scope.committed).toBe(2);
  });

  it('turns a point on the ring into a value: start at the bottom left, half way at the top, end at the bottom right', function() {
    expect(ctrl.valueAt(110 + 88 * Math.cos(135 * Math.PI / 180), 110 + 88 * Math.sin(135 * Math.PI / 180))).toBe(1);
    expect(ctrl.valueAt(110, 110 - 88)).toBe(51); // straight up is half way round: 1 + 0.5 * 99
    expect(ctrl.valueAt(110 + 88 * Math.cos(45 * Math.PI / 180), 110 + 88 * Math.sin(45 * Math.PI / 180))).toBe(100);
    // The gap at the bottom snaps to the nearer end.
    expect(ctrl.valueAt(100, 198)).toBe(1);
    expect(ctrl.valueAt(120, 198)).toBe(100);
  });

  it('draws progress for the value, and keeps a typed number outside the range off the dial', function() {
    expect(ctrl.fraction()).toBeCloseTo(24 / 99, 5);
    expect(host.querySelector('.qm-dial-progress')).not.toBeNull();
    scope.value = 500; root.$digest();
    expect(ctrl.shown()).toBe(100);
    expect(host.querySelector('.qm-dial-input').value).toBe('500'); // what was typed stays in the box
    scope.value = null; root.$digest();
    expect(ctrl.shown()).toBe(1);
    expect(host.querySelector('.qm-dial-progress')).toBeNull();
  });

  it('fades the number of a mark the handle is sitting over', function() {
    var covered = function() { return Array.prototype.map.call(host.querySelectorAll('.qm-dial-mark.is-covered text'), function(t) { return t.textContent; }); };
    expect(covered()).toEqual(['25']);
    scope.value = 52; root.$digest();
    expect(covered()).toEqual(['50']);
    scope.value = 38; root.$digest();
    expect(covered()).toEqual([]);
  });

  it('passes a typed number up, and nothing when the box is cleared', function() {
    var input = angular.element(host.querySelector('.qm-dial-input'));
    input.val('80').triggerHandler('input'); root.$digest();
    expect(scope.value).toBe(80);
    input.val('').triggerHandler('input'); root.$digest();
    expect(scope.value).toBeNull();
  });
});
