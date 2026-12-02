describe('Product tour (opened from the left menu, available on every page)', function() {
  'use strict';
  var root, compile, timeout, host, opener;

  beforeEach(function() {
    angular.mock.module('quoteManagement');
    angular.mock.inject(function($rootScope, $compile, $timeout, $templateCache) {
      root = $rootScope; compile = $compile; timeout = $timeout;
      ['login/login', 'quote-list/quote-list', 'quote-detail/quote-detail', 'support-tickets/support-tickets', 'access/access', 'embed/embed'].forEach(function(path) {
        $templateCache.put('app/components/' + path + '.html', '<div></div>');
      });
    });
    // The menu button that asks for the tour, as it is in index.html.
    host = document.createElement('div');
    host.innerHTML = '<button type="button" id="menu-tour" ng-click="openTour()">Watch tour</button><qm-tour></qm-tour>';
    document.body.appendChild(host);
    compile(host)(root);
    root.$digest();
    opener = host.querySelector('#menu-tour');
  });
  afterEach(function() { if (host) host.remove(); host = null; });

  function open() { opener.focus(); angular.element(opener).triggerHandler('click'); root.$digest(); }

  it('is a menu item, and the video is not in the page until it is opened', function() {
    expect(opener.textContent).toContain('Watch tour');
    expect(host.querySelector('video')).toBeNull();
    expect(host.querySelector('#tour-dialog')).toBeNull();
  });

  it('writes no media address in its template text, so nothing downloads before it is opened', function() {
    var ctrl = angular.element(host.querySelector('qm-tour')).controller('qmTour');
    expect(ctrl.files.mp4).toBe('assets/media/quote-management-tour.mp4');
    open();
    expect(host.querySelector('video').getAttribute('src')).toBeNull();
  });

  it('opens a dialog with the video, an MP4 and a WebM source, a poster and chapter buttons', function() {
    open();
    var dialog = host.querySelector('#tour-dialog');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    var video = dialog.querySelector('video#tour-video');
    expect(video.hasAttribute('controls')).toBe(true);
    expect(video.getAttribute('preload')).toBe('metadata');
    expect(video.getAttribute('poster')).toBe('assets/media/quote-management-tour.jpg');
    var sources = Array.prototype.map.call(video.querySelectorAll('source'), function(source) { return source.getAttribute('src') + ' ' + source.getAttribute('type'); });
    expect(sources).toEqual(['assets/media/quote-management-tour.mp4 video/mp4', 'assets/media/quote-management-tour.webm video/webm']);
    var chapters = Array.prototype.map.call(dialog.querySelectorAll('.qm-tour-chapters button'), function(button) { return button.textContent.trim(); });
    expect(chapters).toEqual(['Sign in', 'Home', 'Filters', 'Open a quote', 'Journey and errors', 'Mark completed', 'Tabs', 'Search', 'Support tickets']);
    timeout.flush(0);
    expect(document.activeElement).toBe(dialog.querySelector('#tour-close'));
  });

  it('lists chapters in order, each starting inside the video', function() {
    var times = angular.element(host.querySelector('qm-tour')).controller('qmTour').chapters.map(function(chapter) { return chapter.time; });
    expect(times[0]).toBe(0);
    times.forEach(function(time, index) { if (index) expect(time).toBeGreaterThan(times[index - 1]); });
    expect(times[times.length - 1]).toBeLessThan(150);
  });

  it('jumps to a chapter and plays from there', function() {
    open();
    var video = host.querySelector('#tour-video');
    var play = spyOn(video, 'play').and.returnValue(Promise.resolve());
    angular.element(host.querySelectorAll('.qm-tour-chapters button')[3]).triggerHandler('click');
    expect(play).toHaveBeenCalled();
    var ctrl = angular.element(host.querySelector('qm-tour')).controller('qmTour');
    ctrl.close(); root.$digest();
    expect(function() { ctrl.seek(10); }).not.toThrow(); // nothing to seek once the video is gone
  });

  it('closes with Close, Escape or a click outside, pauses the video and returns focus to the menu item', function() {
    var ctrl = angular.element(host.querySelector('qm-tour')).controller('qmTour');
    [function() { angular.element(host.querySelector('#tour-close')).triggerHandler('click'); },
     function() { ctrl.keydown({ key: 'Escape', preventDefault: function() {} }); },
     function() { angular.element(host.querySelector('.recovery-dialog-backdrop')).triggerHandler('click'); }].forEach(function(close) {
      open();
      var pause = spyOn(host.querySelector('#tour-video'), 'pause');
      close();
      root.$digest();
      timeout.flush(0);
      expect(pause).toHaveBeenCalled();
      expect(host.querySelector('#tour-dialog')).toBeNull();
      expect(document.activeElement).toBe(opener);
    });
  });

  it('keeps Tab inside the dialog', function() {
    var ctrl = angular.element(host.querySelector('qm-tour')).controller('qmTour');
    open();
    var stops = host.querySelectorAll('#tour-dialog button, #tour-dialog video[controls]');
    stops[stops.length - 1].focus();
    var forward = { key: 'Tab', shiftKey: false, preventDefault: jasmine.createSpy('forward') };
    ctrl.keydown(forward);
    expect(forward.preventDefault).toHaveBeenCalled();
    expect(document.activeElement).toBe(stops[0]);
    var back = { key: 'Tab', shiftKey: true, preventDefault: jasmine.createSpy('back') };
    ctrl.keydown(back);
    expect(back.preventDefault).toHaveBeenCalled();
    expect(document.activeElement).toBe(stops[stops.length - 1]);
  });

  it('closes the phone drawer first, so the video is not behind it', function() {
    root.mobileMenuOpen = true;
    open();
    expect(root.mobileMenuOpen).toBe(false);
  });
});
