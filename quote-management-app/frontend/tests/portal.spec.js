describe('qmPortal (a pop-up that escapes clipping and transforms)', function() {
  'use strict';
  var root, compile, scope, host;

  beforeEach(function() {
    angular.mock.module('quoteManagement');
    angular.mock.inject(function($rootScope, $compile, $templateCache) {
      root = $rootScope; compile = $compile;
      ['login/login', 'quote-list/quote-list', 'quote-detail/quote-detail', 'support-tickets/support-tickets', 'access/access', 'embed/embed'].forEach(function(path) {
        $templateCache.put('app/components/' + path + '.html', '<div></div>');
      });
    });
    scope = root.$new();
    host = document.createElement('div');
    host.style.cssText = 'overflow:hidden;transform:translateY(0)';
    host.innerHTML = '<div id="inner" qm-portal ng-if="open">{{label}}</div>';
    document.body.appendChild(host);
    compile(host)(scope);
  });
  afterEach(function() { scope.$destroy(); host.remove(); });

  it('moves its element to the end of body, keeps its bindings, and removes it when the ng-if turns false', function() {
    scope.label = 'hello'; scope.open = true; root.$digest();
    var node = document.getElementById('inner');
    expect(node.parentNode).toBe(document.body);
    expect(host.contains(node)).toBe(false);
    expect(node.textContent).toBe('hello');
    scope.label = 'changed'; root.$digest();
    expect(node.textContent).toBe('changed');
    scope.open = false; root.$digest();
    expect(document.getElementById('inner')).toBeNull();
  });

  it('removes the element when its scope is destroyed', function() {
    scope.open = true; root.$digest();
    expect(document.getElementById('inner')).not.toBeNull();
    scope.$destroy();
    expect(document.getElementById('inner')).toBeNull();
  });
});
