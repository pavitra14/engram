// The app's entry point. The screens come from expo-router; the one extra job is
// telling Android how to draw the home-screen widgets and choose what one shows, which has to be registered
// before anything renders.
import 'expo-router/entry';

import { registerWidgetConfigurationScreen, registerWidgetTaskHandler } from 'react-native-android-widget';

import { ConfigureWidget } from './src/widgets/configure';
import { widgetTaskHandler } from './src/widgets/handler';

registerWidgetTaskHandler(widgetTaskHandler);
registerWidgetConfigurationScreen(ConfigureWidget);
