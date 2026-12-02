'use strict';

// A rotary dial for choosing a whole number: drag the handle round the ring, press the arrow keys, or type in the middle.
// The value is held by the parent (value in, onChange out), so the dial only ever shows what it is given.
// It is a slider for assistive technology: role="slider" with aria-valuemin/max/now, arrows, Page Up/Down, Home and End.
angular.module('quoteManagement')
  .component('qmDial', {
    bindings: { value: '<', min: '<', max: '<', marks: '<', label: '@', unit: '@', onChange: '&', onCommit: '&' },
    template: [
      '<div class="qm-dial">',
      '  <div class="qm-dial-face" tabindex="0" role="slider" aria-label="{{$ctrl.label}}" aria-orientation="horizontal"',
      '       aria-valuemin="{{$ctrl.min}}" aria-valuemax="{{$ctrl.max}}" aria-valuenow="{{$ctrl.shown()}}" aria-valuetext="{{$ctrl.shown()}} {{$ctrl.unit}}"',
      '       ng-keydown="$ctrl.keydown($event)">',
      '    <svg class="qm-dial-svg" viewBox="0 0 220 220" aria-hidden="true" focusable="false">',
      '      <defs>',
      '        <linearGradient id="qm-dial-gradient" x1="0" y1="1" x2="1" y2="0"><stop offset="0" class="qm-dial-stop-a"/><stop offset="1" class="qm-dial-stop-b"/></linearGradient>',
      '      </defs>',
      '      <path class="qm-dial-track" ng-attr-d="{{$ctrl.arc(1)}}"/>',
      '      <path class="qm-dial-progress" ng-attr-d="{{$ctrl.arc($ctrl.fraction())}}" ng-if="$ctrl.fraction() > 0"/>',
      '      <g ng-repeat="mark in $ctrl.marks track by mark" class="qm-dial-mark" ng-class="{\'is-on\': mark <= $ctrl.shown(), \'is-covered\': $ctrl.covers(mark)}">',
      '        <circle ng-attr-cx="{{$ctrl.point(mark, 70).x}}" ng-attr-cy="{{$ctrl.point(mark, 70).y}}" r="2.6"/>',
      '        <text ng-attr-x="{{$ctrl.point(mark, 106).x}}" ng-attr-y="{{$ctrl.point(mark, 106).y}}" text-anchor="middle" dominant-baseline="central">{{mark}}</text>',
      '      </g>',
      '      <g class="qm-dial-handle" ng-attr-transform="translate({{$ctrl.point($ctrl.shown(), 88).x}} {{$ctrl.point($ctrl.shown(), 88).y}})">',
      '        <circle class="qm-dial-handle-halo" r="19"/><circle class="qm-dial-handle-dot" r="11"/>',
      '      </g>',
      '    </svg>',
      '    <div class="qm-dial-centre">',
      '      <label class="visually-hidden" for="{{$ctrl.inputId}}">{{$ctrl.label}}</label>',
      '      <input class="qm-dial-input" id="{{$ctrl.inputId}}" type="number" inputmode="numeric" step="1" autocomplete="off"',
      '             ng-model="$ctrl.model" ng-model-options="{ getterSetter: true }" ng-keydown="$ctrl.inputKeydown($event)">',
      '      <span class="qm-dial-unit">{{$ctrl.unit}}</span>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('\n'),
    controller: ['$element', '$scope', '$attrs', function($element, $scope, $attrs) {
      var ctrl = this;
      var CENTRE = 110, RADIUS = 88, START = 135, SWEEP = 270;
      var dragging = false;
      var face = null;
      ctrl.inputId = 'qm-dial-input-' + $scope.$id;

      function num(v, fallback) { return typeof v === 'number' && isFinite(v) ? v : fallback; }
      function lo() { return num(ctrl.min, 1); }
      function hi() { return num(ctrl.max, 100); }
      function clamp(v) { return Math.min(hi(), Math.max(lo(), v)); }
      // What the ring shows: the value, held inside the range (a typed 500 does not push the handle off the dial).
      ctrl.shown = function() { return clamp(Math.round(num(ctrl.value, lo()))); };
      // The handle sits over a mark's number when the value is close to it, so that number steps aside.
      ctrl.covers = function(mark) { return Math.abs(mark - ctrl.shown()) < (hi() - lo()) * 0.06; };
      ctrl.fraction = function() { return hi() === lo() ? 0 : (ctrl.shown() - lo()) / (hi() - lo()); };

      // A point on the ring for a value, at a distance from the centre. Angles run clockwise from 3 o'clock; the ring starts
      // at 135° (bottom left) and sweeps 270° round to 45° (bottom right).
      ctrl.point = function(value, distance) {
        var f = hi() === lo() ? 0 : (clamp(value) - lo()) / (hi() - lo());
        var angle = (START + SWEEP * f) * Math.PI / 180;
        return { x: Math.round((CENTRE + distance * Math.cos(angle)) * 100) / 100, y: Math.round((CENTRE + distance * Math.sin(angle)) * 100) / 100 };
      };
      ctrl.arc = function(fraction) {
        var from = ctrl.point(lo(), RADIUS);
        var f = Math.max(0, Math.min(1, fraction));
        var to = ctrl.point(lo() + f * (hi() - lo()), RADIUS);
        return 'M ' + from.x + ' ' + from.y + ' A ' + RADIUS + ' ' + RADIUS + ' 0 ' + (SWEEP * f > 180 ? 1 : 0) + ' 1 ' + to.x + ' ' + to.y;
      };
      // The value under a point of the 220 x 220 drawing. The gap at the bottom snaps to the nearer end.
      ctrl.valueAt = function(x, y) {
        var angle = Math.atan2(y - CENTRE, x - CENTRE) * 180 / Math.PI;
        var relative = (angle - START + 720) % 360;
        if (relative > SWEEP) relative = relative - SWEEP < (360 - SWEEP) / 2 ? SWEEP : 0;
        return clamp(Math.round(lo() + (relative / SWEEP) * (hi() - lo())));
      };

      // The number in the middle: typed text goes to the parent as it is (a number, or nothing when the box is cleared).
      ctrl.model = function(next) {
        if (arguments.length) {
          ctrl.onChange({ value: typeof next === 'number' && isFinite(next) ? next : null });
          return undefined;
        }
        return num(ctrl.value, null);
      };
      function set(v) { ctrl.onChange({ value: clamp(Math.round(v)) }); }

      ctrl.keydown = function(event) {
        if (event.target && event.target.tagName === 'INPUT') return;
        var steps = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 };
        if (steps.hasOwnProperty(event.key)) { event.preventDefault(); set(ctrl.shown() + steps[event.key]); }
        else if (event.key === 'Home') { event.preventDefault(); set(lo()); }
        else if (event.key === 'End') { event.preventDefault(); set(hi()); }
        else if (event.key === 'Enter') { event.preventDefault(); ctrl.onCommit(); }
      };
      ctrl.inputKeydown = function(event) {
        if (event.key === 'Enter') { event.preventDefault(); ctrl.onCommit(); }
        else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { /* the number box steps by itself */ }
        event.stopPropagation();
      };

      function pointer(event) {
        var box = face.getBoundingClientRect();
        if (!box.width) return;
        var value = ctrl.valueAt((event.clientX - box.left) / box.width * 220, (event.clientY - box.top) / box.height * 220);
        $scope.$evalAsync(function() { ctrl.onChange({ value: value }); });
      }
      function down(event) {
        if (event.button !== undefined && event.button > 0) return;
        dragging = true;
        try { face.setPointerCapture(event.pointerId); } catch (error) { /* a synthetic pointer cannot be captured */ }
        var slider = $element[0].querySelector('.qm-dial-face');
        if (slider) slider.focus({ preventScroll: true });
        pointer(event);
        event.preventDefault();
      }
      function move(event) { if (dragging) pointer(event); }
      function up() { dragging = false; }

      ctrl.$postLink = function() {
        face = $element[0].querySelector('.qm-dial-svg');
        face.addEventListener('pointerdown', down);
        face.addEventListener('pointermove', move);
        face.addEventListener('pointerup', up);
        face.addEventListener('pointercancel', up);
      };
      ctrl.$onDestroy = function() {
        if (!face) return;
        face.removeEventListener('pointerdown', down);
        face.removeEventListener('pointermove', move);
        face.removeEventListener('pointerup', up);
        face.removeEventListener('pointercancel', up);
      };
    }]
  });
